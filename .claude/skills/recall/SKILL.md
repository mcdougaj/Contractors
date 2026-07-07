---
name: recall
description: Answer questions about this workspace (where something is, how something works, why a decision was made) using the deterministic brain retrieval engine instead of grep or reading whole files. Use for any "where/what/how/why is X" question about the project.
---

# recall

Retrieve workspace knowledge deterministically. Never open `index.html` or other
large files wholesale to answer a question — the retrieval engine reads only the
highest-scoring section.

## Steps

1. Refresh the index only if files changed:
   ```
   node brain/scan.js --if-stale
   ```
2. Query with the user's question (filler words are stripped automatically):
   ```
   node brain/brain.js "<the question>"
   ```
3. Answer from the returned excerpt(s). Each result is labeled `path:line` — cite it.
4. Only if the excerpt is insufficient, run `node brain/brain.js --list "<question>"`
   and Read the specific `path:line` candidate that looks right — still only the
   relevant section, not the whole file.

## Notes

- Use `--json` when you need machine-readable output.
- The final `--- cost ---` line shows token savings; no need to relay it unless asked.
