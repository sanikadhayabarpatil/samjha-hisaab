# Round 2 demo run-of-show (target: 2 minutes)

## Before recording

- Start with `docker compose up --build` and open `http://localhost:3000`.
- For a second-device demonstration, connect both devices to the same network and open `http://<computer-lan-ip>:3000/?view=worker` on the worker phone. The demo server must be reachable from that device.
- Use Chrome and grant microphone permission if you plan to demonstrate speech recognition. Keep the typed/sample path ready as a fallback.
- Use sample data only. Do not enter real worker names, salaries, phone numbers or identity details.

## Storyboard

**0:00–0:15 — The problem**

“Attendance and advances are often recorded in a diary or messages. The person whose wages are affected may not be able to read the record or understand the language it is written in.”

**0:15–0:35 — Employer creates a record**

In Employer view, say or choose:

`Sunita took leave yesterday and I gave 1500 advance`

Show the pending record. Explain that it is not included in payroll yet.

**0:35–1:05 — Worker understands and responds**

Switch to Worker view (or show the second device). Select Marathi. Play the read-back. Use the voice response button and say “हो” / “नाही”, or use the explicit Yes / No controls. Show the status change.

**1:05–1:30 — Shared record and monthly estimate**

Open Shared ledger. Show the confirmed entry and the month-scoped payroll summary. Explain that pending and disputed records are excluded.

**1:30–1:45 — Dispute path**

Create another entry and choose “No, incorrect”. Show that it remains disputed and excluded. If time allows, mark it reviewed with a note; the original disputed record remains excluded.

**1:45–2:00 — Engineering**

“Samjha Hisaab starts with Docker, requires no secret keys, and has automated tests for parsing, month boundaries, consent immutability and the audit chain. This is a prototype: language coverage, authentication and payroll rules need field validation before a real pilot.”

## Do not claim in the demo

- Do not say it understands all seven languages. Seven localized read-back templates are included; the parser supports a constrained set of phrases.
- Do not call the hash chain blockchain, legal proof, or an independent digital signature.
- Do not call the generated statement bank-verified income proof.
- Do not imply the current demo has secure accounts or private worker/employer roles.


## Optional 10-second profile creation moment

In Employer view, add a profile using the four fields: name, assigned chores/role, monthly wage and preferred language. Show that the new worker appears in the household team list and in the shared wage statement with chores and agreed wage side by side. Explain that profile creation does not invent attendance or wage events.
