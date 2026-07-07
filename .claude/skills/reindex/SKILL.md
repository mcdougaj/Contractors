---
name: reindex
description: Rebuild the second-brain reference map (brain/index.json and dashboard data) after adding, editing, or deleting workspace files. Run at the end of any task that changed files.
---

# reindex

Rebuild the workspace reference map so retrieval offsets and keywords stay correct.

```
node brain/scan.js
```

Then, if the change was structural (new file, new integration, new decision),
also update the Memory pillar before reindexing:

- `memory/workspace-map.md` — files and data flow
- `memory/decisions.md` — why the change was made
- `brain/applications.json` — if an external connection was added/removed
- `brain/routines.json` — if an automation was added/retired

Commit `brain/index.json` and `brain/dashboard-data.js` along with the change
so the next session retrieves against a current map.
