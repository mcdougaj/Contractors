# Contractors — Operating Manual

Contractor safety check-in site plus a second-brain layer (`brain/`) that makes
agent sessions cheap and fast. Read `memory/workspace-map.md` for the full map.

## Retrieval rules (token budget)

- To answer any question about this workspace, use the `recall` skill:
  `node brain/brain.js "<question>"`. Do NOT grep across files or read
  `index.html` (~20k tokens) wholesale — retrieval returns only the relevant
  section (~2k token cap) with `path:line` provenance.
- After changing files, use the `reindex` skill: `node brain/scan.js`, and
  commit the regenerated `brain/index.json` + `brain/dashboard-data.js`.
- When editing `index.html`, Read only the specific line ranges you need
  (find them with `brain.js --list` first).

## Goals

1. **Speed** — `brain/dashboard.html` must load in under 10 seconds; it is
   fully self-contained (no network requests), so it should stay effectively
   instant. Keep it that way: no CDNs, no fetches.
2. **Cost** — a retrieval answer must cost less tokens than reading the source
   file whole. `brain.js` prints the savings on every query; if savings drop
   below ~50%, tighten the index or section granularity.
3. **Trust** — external connections live in `brain/applications.json` with
   risk notes and review dates; automations in `brain/routines.json` with
   retire criteria. Audit quarterly (see the `quarterly-trust-audit` routine).
   Retire anything unrecognized.

## Structure

- `index.html` — the entire check-in app (single file, bilingual EN/ES)
- `qr-codes.html` — printable per-site QR codes (sites from Google Sheet)
- `brain/` — scan.js (indexer), brain.js (retrieval), registries, dashboard
- `memory/` — workspace map + decision log
- `.claude/skills/` — recall, reindex

## Conventions

- Site data is never hardcoded — it comes from the Google Sheet "Site Config" tab.
- All user-facing text needs both EN and ES variants (data-i18n pattern).
- Record non-obvious choices in `memory/decisions.md`.
