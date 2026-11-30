
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  parseUtterance,
  parseConfirmationReply,
  calculatePayroll
} = require('./parser');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'ledger.json');

const LANGUAGES = [
  'en-IN', 'hi-IN', 'mr-IN', 'ta-IN',
  'te-IN', 'kn-IN', 'ml-IN'
];

const DEFAULT_STATE = {
  version: 2,
  workers: [
    {
      id: 'w1',
      name: 'Sunita',
      aliases: ['सुनीता', 'सुनिता'],
      role: 'Cook & kitchen helper',
      monthlySalary: 9000,
      paidLeavesPerMonth: 2,
      preferredLang: 'mr-IN'
    },
    {
      id: 'w2',
      name: 'Ramesh',
      aliases: ['रमेश'],
      role: 'Driver & errands',
      monthlySalary: 16500,
      paidLeavesPerMonth: 2,
      preferredLang: 'hi-IN'
    }
  ],
  entries: [],
  audit: []
};

fs.mkdirSync(DATA_DIR, { recursive: true });

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function saveDB(state) {
  const temp = DB_FILE + '.tmp';

  fs.writeFileSync(
    temp,
    JSON.stringify(state, null, 2),
    { mode: 0o600 }
  );

  fs.renameSync(temp, DB_FILE);
}

function hashRecord(record, previousHash = 'GENESIS') {
  return crypto
    .createHash('sha256')
    .update(previousHash + '|' + JSON.stringify(record))
    .digest('hex');
}

function entryDigest(entry) {
  const snapshot = {
    id: entry.id,
    workerId: entry.workerId,
    workerName: entry.workerName,
    isoDate: entry.isoDate,
    rawText: entry.rawText,
    actions: entry.actions,
    readBacks: entry.readBacks,
    status: entry.status,
    createdAt: entry.createdAt,
    confirmedAt: entry.confirmedAt || null,
    confirmedBy: entry.confirmedBy || null,
    resolutionNote: entry.resolutionNote || null,
    resolvedAt: entry.resolvedAt || null
  };

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(snapshot))
    .digest('hex');
}

function workerDigest(worker) {
  const snapshot = {
    id: worker.id,
    name: worker.name,
    aliases: worker.aliases || [],
    role: worker.role,
    monthlySalary: worker.monthlySalary,
    paidLeavesPerMonth: worker.paidLeavesPerMonth,
    preferredLang: worker.preferredLang
  };

  return crypto
    .createHash('sha256')
    .update(JSON.stringify(snapshot))
    .digest('hex');
}

function appendAudit(db, type, entry, details = {}) {
  const previousHash = db.audit.length
    ? db.audit[db.audit.length - 1].hash
    : 'GENESIS';

  const record = {
    sequence: db.audit.length + 1,
    type,
    entryId: entry?.id || null,
    at: new Date().toISOString(),
    details: {
      ...details,
      entryDigest: entry ? entryDigest(entry) : null
    }
  };

  db.audit.push({
    ...record,
    previousHash,
    hash: hashRecord(record, previousHash)
  });
}

function createBaselineAudit(db) {
  for (const worker of db.workers) {
    appendAudit(
      db,
      'WORKER_PROFILE_BASELINED',
      null,
      {
        workerId: worker.id,
        workerDigest: workerDigest(worker),
        name: worker.name,
        role: worker.role,
        monthlySalary: worker.monthlySalary,
        preferredLang: worker.preferredLang
      }
    );
  }
}

function loadDB() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      const fresh = clone(DEFAULT_STATE);
      createBaselineAudit(fresh);
      saveDB(fresh);
      return fresh;
    }

    const data = JSON.parse(
      fs.readFileSync(DB_FILE, 'utf8')
    );

    if (
      !Array.isArray(data.workers) ||
      !Array.isArray(data.entries) ||
      !Array.isArray(data.audit)
    ) {
      throw new Error('Invalid ledger');
    }

    if ((data.version || 1) < 2) {
      for (const worker of data.workers) {
        if (
          !data.audit.some(item =>
            [
              'WORKER_PROFILE_CREATED',
              'WORKER_PROFILE_BASELINED'
            ].includes(item.type) &&
            item.details?.workerId === worker.id
          )
        ) {
          appendAudit(
            data,
            'WORKER_PROFILE_BASELINED',
            null,
            {
              workerId: worker.id,
              workerDigest: workerDigest(worker),
              name: worker.name,
              role: worker.role,
              monthlySalary: worker.monthlySalary,
              preferredLang: worker.preferredLang
            }
          );
        }
      }

      data.version = 2;
      saveDB(data);
    }

    return data;
  } catch (error) {
    console.error('Ledger read failed:', error.message);

    throw new Error(
      'Ledger could not be read safely. Please inspect data/ledger.json before continuing.'
    );
  }
}

function verifyAudit(audit, entries = [], workers = []) {
  let previous = 'GENESIS';

  const latestByEntry = new Map();
  const latestByWorker = new Map();

  const entryIds = new Set(entries.map(entry => entry.id));
  const workerIds = new Set(workers.map(worker => worker.id));

  let expectedSequence = 1;

  for (const item of audit) {
    if (item.sequence !== expectedSequence++) {
      return false;
    }

    const { hash, previousHash, ...record } = item;

    if (
      previousHash !== previous ||
      hashRecord(record, previous) !== hash
    ) {
      return false;
    }

    previous = hash;

    if (item.entryId) {
      if (!entryIds.has(item.entryId)) {
        return false;
      }

      latestByEntry.set(
        item.entryId,
        item.details?.entryDigest
      );
    }

    if (
      [
        'WORKER_PROFILE_CREATED',
        'WORKER_PROFILE_BASELINED'
      ].includes(item.type) &&
      item.details?.workerId
    ) {
      if (!workerIds.has(item.details.workerId)) {
        return false;
      }

      latestByWorker.set(
        item.details.workerId,
        item.details.workerDigest
      );
    }
  }

  for (const worker of workers) {
    if (
      !latestByWorker.has(worker.id) ||
      latestByWorker.get(worker.id) !== workerDigest(worker)
    ) {
      return false;
    }
  }

  for (const entry of entries) {
    if (
      !latestByEntry.has(entry.id) ||
      latestByEntry.get(entry.id) !== entryDigest(entry)
    ) {
      return false;
    }
  }

  return true;
}

function json(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), geolocation=(), payment=()'
  });

  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';

    req.on('data', chunk => {
      raw += chunk;

      if (raw.length > 20000) {
        reject(new Error('Request too large'));
        req.destroy();
      }
    });

    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });

    req.on('error', reject);
  });
}

function validPeriod(period) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period || '');
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

const server = http.createServer(async (req, res) => {
  const url = new URL(
    req.url,
    `http://${req.headers.host || 'localhost'}`
  );

  if (req.method === 'GET' && url.pathname === '/api/health') {
    let db;

    try {
      db = loadDB();
    } catch (error) {
      return json(res, 503, {
        status: 'error',
        message: error.message
      });
    }

    return json(res, 200, {
      status: 'ok',
      mode: 'zero-key-local',
      supportedLanguages: LANGUAGES,
      auditChainValid: verifyAudit(
        db.audit,
        db.entries,
        db.workers
      ),
      timestamp: new Date().toISOString()
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    try {
      const db = loadDB();
      const now = new Date();

      const period = url.searchParams.get('period') ||
        `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

      if (!validPeriod(period)) {
        return json(res, 400, {
          ok: false,
          error: 'Period must use YYYY-MM format.'
        });
      }

      return json(res, 200, {
        workers: db.workers,
        entries: db.entries,
        payrolls: db.workers.map(worker =>
          calculatePayroll(worker, db.entries, period)
        ),
        period,
        audit: db.audit
          .slice(-30)
          .reverse()
          .map(({ hash, sequence, type, entryId, at, previousHash }) => ({
            hash,
            sequence,
            type,
            entryId,
            at,
            previousHash
          })),
        auditChainValid: verifyAudit(
          db.audit,
          db.entries,
          db.workers
        ),
        zeroKeyReady: true
      });
    } catch (error) {
      return json(res, 503, {
        ok: false,
        error: error.message
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/workers') {
    try {
      const body = await readBody(req);

      const name = String(body.name || '')
        .trim()
        .replace(/\s+/g, ' ');

      const role = String(body.role || '')
        .trim()
        .replace(/\s+/g, ' ');

      const monthlySalary = Number(body.monthlySalary);
      const preferredLang = String(body.preferredLang || '');

      if (name.length < 2 || name.length > 60) {
        return json(res, 422, {
          ok: false,
          error: 'Name must be between 2 and 60 characters.'
        });
      }

      if (role.length < 2 || role.length > 100) {
        return json(res, 422, {
          ok: false,
          error: 'Role or chores must be between 2 and 100 characters.'
        });
      }

      if (
        !Number.isFinite(monthlySalary) ||
        monthlySalary < 1 ||
        monthlySalary > 10000000
      ) {
        return json(res, 422, {
          ok: false,
          error: 'Enter a valid monthly wage greater than ₹0.'
        });
      }

      if (!LANGUAGES.includes(preferredLang)) {
        return json(res, 422, {
          ok: false,
          error: 'Choose one of the supported languages.'
        });
      }

      const db = loadDB();

      if (
        db.workers.some(
          worker =>
            worker.name.toLocaleLowerCase('en-IN') ===
            name.toLocaleLowerCase('en-IN')
        )
      ) {
        return json(res, 409, {
          ok: false,
          error: 'A worker with this name already exists. Use a distinguishing name.'
        });
      }

      const worker = {
        id: crypto.randomUUID(),
        name,
        aliases: [],
        role,
        monthlySalary: Math.round(monthlySalary * 100) / 100,
        paidLeavesPerMonth: 2,
        preferredLang,
        createdAt: new Date().toISOString()
      };

      db.workers.push(worker);

      appendAudit(
        db,
        'WORKER_PROFILE_CREATED',
        null,
        {
          workerId: worker.id,
          workerDigest: workerDigest(worker),
          name: worker.name,
          role: worker.role,
          monthlySalary: worker.monthlySalary,
          preferredLang
        }
      );

      saveDB(db);

      return json(res, 201, {
        ok: true,
        worker,
        auditChainValid: verifyAudit(
          db.audit,
          db.entries,
          db.workers
        )
      });
    } catch (error) {
      return json(res, 400, {
        ok: false,
        error: error.message
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/utterance') {
    try {
      const body = await readBody(req);

      if (
        typeof body.text !== 'string' ||
        body.text.trim().length > 500
      ) {
        return json(res, 422, {
          ok: false,
          error: 'Entry text must be between 1 and 500 characters.'
        });
      }

      const db = loadDB();
      const parsed = parseUtterance(body.text, db.workers);

      if (!parsed.ok) {
        return json(res, 422, {
          ok: false,
          error: parsed.error
        });
      }

      const entry = {
        id: crypto.randomUUID(),
        workerId: parsed.workerId,
        workerName: parsed.workerName,
        isoDate: parsed.isoDate,
        relativeLabel: parsed.relativeLabel,
        rawText: parsed.rawText,
        actions: parsed.actions,
        readBacks: parsed.readBacks,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
        confirmedAt: null,
        confirmedBy: null,
        hash: null
      };

      db.entries.unshift(entry);

      appendAudit(
        db,
        'ENTRY_CREATED',
        entry,
        {
          status: 'PENDING',
          workerId: entry.workerId
        }
      );

      saveDB(db);

      return json(res, 201, {
        ok: true,
        entry
      });
    } catch (error) {
      return json(res, 400, {
        ok: false,
        error: error.message
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/confirm') {
    try {
      const body = await readBody(req);
      const db = loadDB();

      const entry = db.entries.find(
        item => item.id === body.entryId
      );

      if (!entry) {
        return json(res, 404, {
          ok: false,
          error: 'Entry not found.'
        });
      }

      if (entry.status !== 'PENDING') {
        return json(res, 409, {
          ok: false,
          error: `This entry is already ${entry.status.toLowerCase()}. Resolved records cannot be overwritten.`
        });
      }

      const decision = body.decision ||
        parseConfirmationReply(body.replyText);

      if (!['CONFIRMED', 'DISPUTED'].includes(decision)) {
        return json(res, 422, {
          ok: false,
          error: 'I could not understand that response. Say yes/ho/haan or no/nahi.'
        });
      }

      entry.status = decision;
      entry.confirmedBy = body.replyText
        ? String(body.replyText).slice(0, 160)
        : 'Tap response';

      entry.confirmedAt = new Date().toISOString();

      appendAudit(
        db,
        decision === 'CONFIRMED'
          ? 'WORKER_CONFIRMED'
          : 'WORKER_DISPUTED',
        entry,
        {
          decision,
          confirmation: entry.confirmedBy
        }
      );

      const last = db.audit[db.audit.length - 1];
      entry.hash = last.hash;

      saveDB(db);

      return json(res, 200, {
        ok: true,
        entry,
        auditChainValid: verifyAudit(
          db.audit,
          db.entries,
          db.workers
        )
      });
    } catch (error) {
      return json(res, 400, {
        ok: false,
        error: error.message
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/resolve-dispute') {
    try {
      const body = await readBody(req);
      const db = loadDB();

      const entry = db.entries.find(
        item => item.id === body.entryId
      );

      if (!entry) {
        return json(res, 404, {
          ok: false,
          error: 'Entry not found.'
        });
      }

      if (entry.status !== 'DISPUTED') {
        return json(res, 409, {
          ok: false,
          error: 'Only disputed entries can be reviewed.'
        });
      }

      const note = String(body.note || '').trim();

      if (note.length < 4) {
        return json(res, 422, {
          ok: false,
          error: 'Add a short note describing the mutually agreed correction.'
        });
      }

      entry.resolutionNote = note.slice(0, 300);
      entry.resolvedAt = new Date().toISOString();
      entry.status = 'RESOLVED_NOT_INCLUDED';

      appendAudit(
        db,
        'DISPUTE_RESOLVED_NOT_INCLUDED',
        entry,
        {
          note: entry.resolutionNote
        }
      );

      entry.hash = db.audit[db.audit.length - 1].hash;

      saveDB(db);

      return json(res, 200, {
        ok: true,
        entry,
        auditChainValid: verifyAudit(
          db.audit,
          db.entries,
          db.workers
        )
      });
    } catch (error) {
      return json(res, 400, {
        ok: false,
        error: error.message
      });
    }
  }

  // FIX: Reset now creates baseline audit events for every
  // default worker before saving the new ledger.
  if (req.method === 'POST' && url.pathname === '/api/reset') {
    try {
      const fresh = clone(DEFAULT_STATE);

      createBaselineAudit(fresh);

      const auditChainValid = verifyAudit(
        fresh.audit,
        fresh.entries,
        fresh.workers
      );

      if (!auditChainValid) {
        throw new Error('New audit chain failed verification.');
      }

      saveDB(fresh);

      return json(res, 200, {
        ok: true,
        auditChainValid
      });
    } catch (error) {
      return json(res, 500, {
        ok: false,
        error: error.message
      });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/audit') {
    try {
      const db = loadDB();

      return json(res, 200, {
        valid: verifyAudit(
          db.audit,
          db.entries,
          db.workers
        ),
        events: db.audit
      });
    } catch (error) {
      return json(res, 503, {
        ok: false,
        error: error.message
      });
    }
  }

  if (req.method === 'GET') {
    let pathname;

    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return json(res, 400, {
        error: 'Bad path'
      });
    }

    const relative = pathname === '/'
      ? 'index.html'
      : pathname.replace(/^\/+/, '');

    const publicRoot = path.resolve(__dirname, 'public');
    const file = path.resolve(publicRoot, relative);

    if (
      file !== publicRoot &&
      !file.startsWith(publicRoot + path.sep)
    ) {
      return json(res, 403, {
        error: 'Forbidden'
      });
    }

    fs.readFile(file, (error, content) => {
      if (error) {
        res.writeHead(404, {
          'Content-Type': 'text/plain; charset=utf-8'
        });

        return res.end('Not found');
      }

      res.writeHead(200, {
        'Content-Type':
          mime[path.extname(file)] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy':
          'camera=(), geolocation=(), payment=()'
      });

      res.end(content);
    });

    return;
  }

  json(res, 404, {
    ok: false,
    error: 'Route not found.'
  });
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Samjha Hisaab listening on 0.0.0.0:${PORT}`
    );
  });
}

module.exports = {
  server,
  verifyAudit,
  hashRecord
};
