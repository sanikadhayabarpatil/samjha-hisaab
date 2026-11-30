
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const temp = fs.mkdtempSync(
  path.join(os.tmpdir(), 'samjha-test-')
);

process.env.DATA_DIR = temp;

const {
  parseIndianAmount,
  parseUtterance,
  parseConfirmationReply,
  calculatePayroll
} = require('./parser');

const { server } = require('./server');

const workers = [
  {
    id: 'w1',
    name: 'Sunita',
    aliases: ['सुनीता', 'सुनिता'],
    role: 'Cook',
    monthlySalary: 9000,
    paidLeavesPerMonth: 2,
    preferredLang: 'mr-IN'
  },
  {
    id: 'w2',
    name: 'Ramesh',
    role: 'Driver',
    monthlySalary: 16500,
    paidLeavesPerMonth: 2,
    preferredLang: 'hi-IN'
  }
];

async function run() {
  // Amount parsing
  assert.equal(parseIndianAmount('dedh hazaar advance diya'), 1500);
  assert.equal(parseIndianAmount('paanch sau bonus'), 500);
  assert.equal(parseIndianAmount('gave ₹2,000 advance'), 2000);
  assert.equal(parseIndianAmount('dhai hazaar advance'), 2500);

  // Attendance parsing
  const half = parseUtterance(
    'Sunita subah aayi thi shaam ko nahi aayi',
    workers
  );

  assert.equal(half.ok, true);
  assert.equal(half.actions[0].type, 'HALF_LEAVE');
  assert.equal(half.actions[0].days, 0.5);

  const compound = parseUtterance(
    'Sunita took leave yesterday and I gave 1500 advance',
    workers
  );

  assert.equal(compound.ok, true);
  assert.equal(compound.actions.length, 2);
  assert.ok(compound.readBacks['mr-IN'].includes('₹1500'));

  assert.equal(
    parseUtterance('UnknownPerson took leave', workers).ok,
    false,
    'unknown worker must never silently map to another worker'
  );

  // Confirmation parsing
  assert.equal(parseConfirmationReply('Ho barobar aahe'), 'CONFIRMED');
  assert.equal(parseConfirmationReply('Haan sahi hai'), 'CONFIRMED');
  assert.equal(parseConfirmationReply('Nahi chook aahe'), 'DISPUTED');
  assert.equal(parseConfirmationReply('नाही'), 'DISPUTED');
  assert.equal(parseConfirmationReply('हो'), 'CONFIRMED');

  assert.equal(
    parseConfirmationReply('I know'),
    'UNKNOWN',
    'substring no must not accidentally dispute a reply'
  );

  assert.equal(
    parseConfirmationReply('yesterday'),
    'UNKNOWN',
    'substring yes must not accidentally confirm a reply'
  );

  assert.equal(
    parseConfirmationReply('नाही'),
    'DISPUTED',
    'Indic-script replies must preserve combining marks'
  );

  assert.equal(
    parseUtterance('Sunitaaa took leave', workers).ok,
    false,
    'worker names must match complete tokens, not substrings'
  );

  // Ambiguous date handling
  const ambiguousHindiDate = parseUtterance(
    'सुनीता कल छुट्टी पर थी',
    workers,
    new Date('2026-11-29T12:00:00Z')
  );

  assert.equal(
    ambiguousHindiDate.ok,
    false,
    'ambiguous Hindi kal must not silently choose yesterday or tomorrow'
  );

  const explicitYesterday = parseUtterance(
    'Sunita took leave yesterday',
    workers,
    new Date('2026-11-29T12:00:00Z')
  );

  assert.equal(explicitYesterday.ok, true);
  assert.equal(explicitYesterday.isoDate, '2026-11-28');

  // Payroll calculations
  const payrollEntries = [
    {
      workerId: 'w1',
      isoDate: '2026-11-03',
      status: 'CONFIRMED',
      actions: [{ type: 'FULL_LEAVE', days: 3, amount: 0 }]
    },
    {
      workerId: 'w1',
      isoDate: '2026-11-04',
      status: 'CONFIRMED',
      actions: [{ type: 'ADVANCE', days: 0, amount: 1500 }]
    },
    {
      workerId: 'w1',
      isoDate: '2026-11-05',
      status: 'PENDING',
      actions: [{ type: 'ADVANCE', days: 0, amount: 5000 }]
    },
    {
      workerId: 'w1',
      isoDate: '2026-10-05',
      status: 'CONFIRMED',
      actions: [{ type: 'ADVANCE', days: 0, amount: 7000 }]
    }
  ];

  const pay = calculatePayroll(
    workers[0],
    payrollEntries,
    '2026-11'
  );

  assert.equal(pay.chargeableLeaveDays, 1);
  assert.equal(pay.leaveDeduction, 300);
  assert.equal(pay.advances, 1500);
  assert.equal(pay.netPayable, 7200);

  const olderMonth = calculatePayroll(
    workers[0],
    payrollEntries,
    '2026-10'
  );

  assert.equal(
    olderMonth.advances,
    7000,
    'months must be calculated independently'
  );

  await new Promise(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const base = `http://127.0.0.1:${server.address().port}`;

  const post = async (endpoint, body) => {
    return fetch(base + endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
  };

  try {
    // Health and frontend
    let response = await fetch(base + '/api/health');

    assert.equal(response.status, 200);

    assert.equal(
      (await response.json()).mode,
      'zero-key-local'
    );

    response = await fetch(base + '/');

    assert.equal(response.status, 200);
    assert.match(await response.text(), /Samjha Hisaab/);

    response = await fetch(base + '/app.js');

    assert.equal(response.status, 200);
    assert.match(await response.text(), /function createEntry/);

    // Worker profile creation
    response = await post('/api/workers', {
      name: 'Asha Test',
      role: 'Cooking and cleaning',
      monthlySalary: 8500,
      preferredLang: 'mr-IN'
    });

    assert.equal(response.status, 201);

    const addedWorker = (await response.json()).worker;

    assert.equal(addedWorker.name, 'Asha Test');
    assert.equal(addedWorker.role, 'Cooking and cleaning');

    // Duplicate profile rejection
    response = await post('/api/workers', {
      name: 'Asha Test',
      role: 'Cooking',
      monthlySalary: 8500,
      preferredLang: 'mr-IN'
    });

    assert.equal(response.status, 409);

    // Invalid profile rejection
    response = await post('/api/workers', {
      name: 'Invalid',
      role: '',
      monthlySalary: -1,
      preferredLang: 'xx'
    });

    assert.equal(response.status, 422);

    // Create attendance entry
    response = await post('/api/utterance', {
      text: 'Sunita took leave yesterday and I gave 1500 advance'
    });

    assert.equal(response.status, 201);

    const created = await response.json();

    assert.equal(created.entry.status, 'PENDING');

    // Worker confirms entry
    response = await post('/api/confirm', {
      entryId: created.entry.id,
      replyText: 'Ho barobar aahe'
    });

    assert.equal(response.status, 200);

    assert.equal(
      (await response.json()).entry.status,
      'CONFIRMED'
    );

    // Resolved entries cannot be overwritten
    response = await post('/api/confirm', {
      entryId: created.entry.id,
      decision: 'DISPUTED'
    });

    assert.equal(response.status, 409);

    // A second worker can have an independent pending entry
    response = await post('/api/utterance', {
      text: 'Ramesh took leave today'
    });

    assert.equal(response.status, 201);

    response = await fetch(base + '/api/state?period=2026-11');

    const state = await response.json();

    assert.equal(
      state.entries.filter(e => e.status === 'PENDING').length,
      1
    );

    // UI must render every pending entry
    const appSource = fs.readFileSync(
      path.join(__dirname, 'public', 'app.js'),
      'utf8'
    );

    assert.match(appSource, /function pendingEntries\(\)/);

    assert.match(
      appSource,
      /entries\.map\(entry=>entryCard\(entry,lang2,true\)\)/
    );

    // Invalid payroll period
    response = await fetch(base + '/api/state?period=2026-13');

    assert.equal(response.status, 400);

    // Oversized utterance
    response = await post('/api/utterance', {
      text: 'x'.repeat(501)
    });

    assert.equal(response.status, 422);

    // Health checks must not add duplicate audit events
    const auditBefore = (
      await (await fetch(base + '/api/audit')).json()
    ).events.length;

    await fetch(base + '/api/health');

    const auditAfter = (
      await (await fetch(base + '/api/audit')).json()
    ).events.length;

    assert.equal(auditAfter, auditBefore);

    assert.equal(state.auditChainValid, true);

    assert.equal(
      state.entries.find(e => e.id === created.entry.id).status,
      'CONFIRMED'
    );

    assert.ok(
      state.workers.some(w => w.name === 'Asha Test')
    );

    assert.equal(
      state.payrolls.find(p => p.workerId === addedWorker.id).monthlySalary,
      8500
    );

    // Unknown worker must be rejected by the HTTP endpoint
    response = await post('/api/utterance', {
      text: 'Someone took leave'
    });

    assert.equal(response.status, 422);

    // Entry deletion tamper detection
    const ledgerPath = path.join(temp, 'ledger.json');

    const deletedEntry = JSON.parse(
      fs.readFileSync(ledgerPath, 'utf8')
    );

    deletedEntry.entries = deletedEntry.entries.filter(
      e => e.id !== created.entry.id
    );

    fs.writeFileSync(ledgerPath, JSON.stringify(deletedEntry));

    response = await fetch(base + '/api/health');

    assert.equal(
      (await response.json()).auditChainValid,
      false,
      'deleting a ledger entry must invalidate the audit check'
    );

    // Entry modification tamper detection
    const tampered = JSON.parse(
      fs.readFileSync(ledgerPath, 'utf8')
    );

    tampered.entries.push(created.entry);

    fs.writeFileSync(ledgerPath, JSON.stringify(tampered));

    tampered.entries[0].actions[0].amount = 999999;

    fs.writeFileSync(ledgerPath, JSON.stringify(tampered));

    response = await fetch(base + '/api/health');

    const health = await response.json();

    assert.equal(
      health.auditChainValid,
      false,
      'tampering with a stored entry must invalidate the ledger digest'
    );

    // Worker modification tamper detection
    const workerTamper = JSON.parse(
      fs.readFileSync(ledgerPath, 'utf8')
    );

    workerTamper.entries[0].actions[0].amount = 1500;

    workerTamper.workers.find(
      w => w.name === 'Asha Test'
    ).monthlySalary = 1;

    fs.writeFileSync(ledgerPath, JSON.stringify(workerTamper));

    response = await fetch(base + '/api/health');

    const workerHealth = await response.json();

    assert.equal(
      workerHealth.auditChainValid,
      false,
      'tampering with a stored worker profile must invalidate the audit check'
    );

    // Worker deletion tamper detection
    const deletedWorker = JSON.parse(
      fs.readFileSync(ledgerPath, 'utf8')
    );

    deletedWorker.workers = deletedWorker.workers.filter(
      w => w.name !== 'Asha Test'
    );

    fs.writeFileSync(ledgerPath, JSON.stringify(deletedWorker));

    response = await fetch(base + '/api/health');

    assert.equal(
      (await response.json()).auditChainValid,
      false,
      'deleting a worker profile must invalidate the audit check'
    );

    // ------------------------------------------------
    // NEW REGRESSION TEST: RESET MUST REBUILD AUDIT
    // ------------------------------------------------

    response = await post('/api/reset', {});

    assert.equal(
      response.status,
      200,
      'reset endpoint should succeed'
    );

    const resetResult = await response.json();

    assert.equal(resetResult.ok, true);

    assert.equal(
      resetResult.auditChainValid,
      true,
      'reset must create a valid baseline audit chain'
    );

    // Verify the audit endpoint after reset
    response = await fetch(base + '/api/audit');

    assert.equal(response.status, 200);

    const resetAudit = await response.json();

    assert.equal(
      resetAudit.valid,
      true,
      'audit endpoint must report a valid chain after reset'
    );

    assert.equal(
      resetAudit.events.length,
      2,
      'reset must create baseline events for both default workers'
    );

    assert.ok(
      resetAudit.events.every(
        event => event.type === 'WORKER_PROFILE_BASELINED'
      ),
      'reset should contain baseline events for default worker profiles'
    );

    // Verify health endpoint after reset
    response = await fetch(base + '/api/health');

    assert.equal(response.status, 200);

    const resetHealth = await response.json();

    assert.equal(
      resetHealth.auditChainValid,
      true,
      'health check must remain valid after reset'
    );

    // Verify reset restored default state
    response = await fetch(base + '/api/state?period=2026-11');

    assert.equal(response.status, 200);

    const resetState = await response.json();

    assert.equal(resetState.workers.length, 2);
    assert.equal(resetState.entries.length, 0);

    assert.ok(
      resetState.workers.some(w => w.name === 'Sunita')
    );

    assert.ok(
      resetState.workers.some(w => w.name === 'Ramesh')
    );

    assert.equal(
      resetState.auditChainValid,
      true,
      'reset state must have a valid audit chain'
    );

    console.log(
      'PASS: parser boundaries, multilingual confirmation tokens, ambiguous-date rejection, worker matching, profile validation, month-scoped payroll, multiple pending-entry UI coverage, confirmation immutability, deletion/edit tamper detection, audit chain, period validation, HTTP flow, and reset audit regression.'
    );

  } finally {
    server.close();
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  server.close();
  process.exitCode = 1;
});
