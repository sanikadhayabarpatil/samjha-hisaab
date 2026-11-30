# Samjha Hisaab

**A voice-first wage and attendance record that both sides can understand.**

Samjha Hisaab helps household employers and workers create a shared record of attendance, advances and bonuses. An employer records an event; the app prepares a read-back in the worker's selected language; the worker confirms or disputes it. Only confirmed entries are included in the selected month's estimate.

## Run locally

Requirements: Node.js 20+.

```bash
npm start
```

Open http://localhost:3000.

Run the automated checks:

```bash
npm test
```

## Run with Docker

```bash
docker compose up --build
```

Open http://localhost:3000. The app starts without `.env`, API keys, or third-party AI credentials. Persistent JSON data is stored in the named Docker volume `samjha_data`.

To stop:

```bash
docker compose down
```

To remove the demo's persisted data too:

```bash
docker compose down -v
```

## 60-second product walkthrough

1. In Employer view, use a sample phrase such as `Sunita took leave yesterday and I gave 1500 advance`.
2. The app creates a **PENDING** record. It does not yet affect payroll.
3. Switch to Worker view, choose Marathi or Hindi, and listen to the read-back. Confirm with the voice button (Chrome speech recognition) or the Yes / No controls. For a two-device demo on the same network, open the app on the worker phone at `http://<host-ip>:3000/?view=worker`.
4. Open Shared ledger. The entry status and audit event are visible; the selected month's payroll uses confirmed entries only.
5. Change the month to see that earlier months do not leak into the current statement.

## What is implemented

- Browser speech input (`SpeechRecognition` / `webkitSpeechRecognition`) where supported.
- Browser speech playback (`speechSynthesis`) where supported.
- Typed entry and sample phrases as accessible fallbacks.
- Seven read-back template locales: English, Hindi, Marathi, Tamil, Telugu, Kannada and Malayalam.
- A constrained, deterministic phrase parser for a documented subset of English and Romanized expressions.
- Explicit whole-token worker matching: unknown or partial names are rejected instead of silently assigned to another worker.
- All pending records are displayed in both employer read-back and worker response views; confirming one does not hide other pending records.
- Ambiguous Hindi/Romanized `kal` dates are rejected rather than silently interpreted as yesterday or tomorrow.
- Confirmation replies use whole-token matching, avoiding accidental matches such as `no` inside `know` or `yes` inside `yesterday`.
- Pending → confirmed / disputed consent workflow; resolved entries cannot be overwritten by the confirmation endpoint.
- Month-scoped payroll estimate; pending and disputed records are excluded.
- Append-only, hash-linked local audit events with chain verification.
- JSON persistence using atomic temp-file replacement.
- Responsive employer, worker and shared-ledger views.
- No mandatory keys or external runtime services.

## Important prototype limitations

This is a working hackathon prototype, not a production payroll, legal, banking or identity-verification system.

- The seven language options provide localized read-back templates; they do **not** mean that the parser understands arbitrary speech in all seven languages.
- Speech recognition depends on browser support, microphone permissions, language packs and browser-vendor behavior. The app's own server does not call a speech API.
- Browser speech recognition may send audio to the browser provider; do not use real worker financial or identity data in this public demo.
- The parser only recognizes a small set of tested English, Romanized and a few explicit Hindi/Marathi-script terms and phrases. It rejects unsupported or ambiguous entries rather than guessing.
- The worker/employer views are role-oriented demo views backed by one local server. `?view=worker` opens the worker screen directly on a second device on the same network, but there are no authenticated accounts, role permissions or secure multi-device sessions.
- Demo workers and salary figures are sample data. Configure real users and wages only after adding authentication, consent/privacy controls and a proper database.
- Payroll uses a simplified 30-day daily-rate model and the sample paid-leave allowance. Actual wages, holidays, deductions and employment terms vary; this estimate is not a legal determination.
- Hash-linked audit events detect edits and deletion of tracked entries/profiles in the stored event chain when verified, but local file access or a database administrator can rewrite the entire chain. It is not a blockchain, digital signature, independent timestamp or legal proof.
- Income summaries are self-generated statements, not bank-verified income certificates.
- No encryption-at-rest, account authentication, role authorization, backups, multi-device sync, or production-grade concurrency control is included. Treat the prototype as a controlled demo on a trusted network, never as a public production service.

## Before a real pilot

1. Interview workers and employers in the target locality; validate the wording and workflow with paid, informed participants.
2. Have native speakers review every read-back and voice interaction; test dialects, numbers, names, dates and noisy environments.
3. Add phone-based identity and role authentication, explicit informed consent, access control and a worker-controlled data export/deletion flow.
4. Replace JSON storage with a transactional database, encrypted backups, audit signing with protected keys, monitoring and recovery procedures.
5. Have local employment/payroll counsel review the wage model, deductions, record retention and certificate language.
6. Run a small opt-in pilot and measure record comprehension, correction rates, completion time, speech error rate and worker trust.

## Add a househelp profile

From Employer view, use the four-field **Add househelp** form: name, assigned chores/role, monthly wage and preferred language. Profiles are saved in the persistent local ledger and immediately appear in the worker list and monthly wage statement. Creating a profile does not create attendance, advances or payroll events. Duplicate names and invalid values are rejected.

The assigned chores/role and agreed monthly wage are displayed together in the shared wage statement.

## API

- `GET /api/health` — engine and audit health.
- `GET /api/state?period=YYYY-MM` — workers, entries, month payroll and recent audit events.
- `POST /api/workers` — create a worker profile with `{ "name", "role", "monthlySalary", "preferredLang" }`.
- `POST /api/utterance` — `{ "text": "Sunita took leave yesterday" }`.
- `POST /api/confirm` — `{ "entryId": "...", "replyText": "Ho" }` or explicit `decision`.
- `POST /api/reset` — resets the local demo data.
- `GET /api/audit` — complete local audit chain and verification result.

## Project structure

```text
.
├── Dockerfile
├── docker-compose.yml
├── package.json
├── parser.js
├── server.js
├── test.js
├── data/
└── public/
    └── index.html
```

## Product principle

**A record is not shared understanding until the worker can hear it, understand it, and respond.**
