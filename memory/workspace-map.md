# Workspace Map

The single authoritative map of what exists in this workspace and how data flows
through it. Update this file when structure changes, then run `node brain/scan.js`.

## What this project is

A contractor safety check-in system for job sites. Contractors scan a
site-specific QR code, complete safety training on their phone, and their
check-in is recorded. Fully bilingual (English/Spanish).

## Files

- `index.html` — the entire check-in app (single file: styles, markup, logic).
  Contains the identity form, section-by-section safety training with time
  tracking, the evacuation map step with rally points, the 5-case decision
  engine for returning contractors, EN/ES translations, and webhook submission.
- `qr-codes.html` — printable QR code sheet, one code per job site, site list
  pulled live from the Google Sheet.
- `qr-EVERETT01.png` — static QR code for the Everett site.
- `evacuation-map.png` — site evacuation map with rally points, shown during training.

## Data flow

1. Site list: Google Sheet "Site Config" tab → CSV export → `index.html` and
   `qr-codes.html` at page load. Sites are never hardcoded.
2. Returning contractor lookup: `index.html` → n8n `contractor-lookup` webhook →
   decision engine picks one of 5 cases (see decisions.md).
3. Completed check-in: `index.html` → n8n `contractor-checkin` webhook →
   downstream storage handled inside n8n.

Endpoints and risk notes live in `brain/applications.json`.

## The 5-case decision engine (index.html)

For returning contractors, the lookup result routes to one of:
1. **Entry Approved** — training current, nothing needed.
2. **Quick Confirmation Needed** — minor confirmation before entry.
3. **Updated Safety Training Required** — training content changed since last visit.
4. **Re-Acknowledgment Required** — acknowledgments expired.
5. **Please Report to the Site Office** — cannot self-clear; human review.

## Second-brain system (this layer)

- `brain/scan.js` — indexes the workspace into `brain/index.json` (reference map).
- `brain/brain.js` — deterministic retrieval: score → read one section → follow pointers.
- `brain/applications.json` / `brain/routines.json` — Application and Routine registries.
- `brain/dashboard.html` — visual overview of all four pillars (open directly, no server needed).
- `memory/` — this map plus `decisions.md`.
- `.claude/skills/` — `recall` and `reindex` skills.
