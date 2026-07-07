# Decision Log

Why things are the way they are. Newest first. Add an entry whenever a
non-obvious choice is made, then run `node brain/scan.js`.

## 2026-07-07 — Second brain: deterministic retrieval over LLM file search

Added `brain/` so agent sessions answer workspace questions by running
`node brain/brain.js "query"` instead of grep/reading whole files. The index
stores keywords and byte offsets per section; retrieval reads only the winning
slice. Rationale: `index.html` alone is ~80KB (~20k tokens) — reading it whole
for every question burns context and money.

## 2026-03-26 — Site data lives in a Google Sheet, not in code

`index.html` and `qr-codes.html` fetch the site list from the "Site Config"
sheet CSV export at load time. Non-developers can add/rename sites without a
deploy. Trade-off: the sheet must stay link-readable (see applications.json risk notes).

## 2026-03-26 — Full Spanish translations

All safety training literature is translated, with a language toggle added
2026-03-25. Reason: significant share of contractors are Spanish-speaking;
safety content must be understood, not just acknowledged.

## 2026-03-25 — 5-case decision engine for returning contractors

Returning contractors don't repeat full training every visit. The lookup
webhook returns history and the engine routes to one of five outcomes
(approved / quick confirm / retrain / re-acknowledge / report to office).
See workspace-map.md for the case list.

## 2026-03-12 — Section-by-section training with time tracking

Training is gated per section with minimum read times, plus an evacuation map
step with rally points. Prevents click-through compliance.

## 2026-03-11 — n8n webhook instead of EmailJS

Form submission switched from EmailJS to an n8n webhook on day one. n8n owns
downstream routing (storage, notifications) so the frontend never changes when
the backend workflow does.
