#!/usr/bin/env node
// brain.js — deterministic retrieval over the workspace reference map.
//
// Instead of grepping or reading whole files into an LLM context, this:
//   1. strips the query down to meaningful keywords
//   2. scores every indexed file/section WITHOUT opening any file
//   3. reads ONLY the highest-scoring section's byte range
//   4. follows one level of local pointers if that section references another file
//   5. reports how many tokens were returned vs. what reading whole files would cost
//
// Usage:
//   node brain/brain.js "where is the evacuation map shown?"
//   node brain/brain.js --json "n8n webhook"        machine-readable output
//   node brain/brain.js --list "spanish toggle"     ranked candidates only, read nothing
'use strict';

const fs = require('fs');
const path = require('path');
const { tokenize, score, estTokens } = require('./lib');

const ROOT = path.resolve(__dirname, '..');
const INDEX_PATH = path.join(__dirname, 'index.json');
const EXCERPT_CHAR_BUDGET = 8000; // ~2k tokens max returned per query
const POINTER_DEPTH = 1;

const stripTags = html => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z]+;/gi, ' ')
  .replace(/[ \t]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n');

function loadIndex() {
  if (!fs.existsSync(INDEX_PATH)) {
    console.error('No index found. Run: node brain/scan.js');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
}

// Rank all sections across all files. File-level score is added at reduced
// weight so a strong file lifts its sections without drowning section signal.
function rank(index, queryTerms) {
  const ranked = [];
  for (const file of index.files) {
    const fScore = score(queryTerms, file);
    for (const sec of file.sections) {
      const s = score(queryTerms, { title: sec.title, path: file.path, keywords: sec.keywords });
      if (s + fScore > 0) ranked.push({ file, sec, score: s + fScore * 0.5 });
    }
    if (file.sections.length === 0 && fScore > 0) ranked.push({ file, sec: null, score: fScore });
  }
  return ranked.sort((a, b) => b.score - a.score);
}

// Read only the section's byte range from disk; never the whole file.
function readSection(file, sec, budget) {
  if (!sec) return { text: `(binary asset: ${file.path}, ${file.bytes} bytes)`, chars: 0 };
  const fd = fs.openSync(path.join(ROOT, file.path), 'r');
  try {
    const len = Math.min(sec.end - sec.start, budget * 2);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, sec.start);
    let text = buf.toString('utf8');
    if (file.type === 'html' && sec.kind !== 'script') text = stripTags(text);
    text = text.trim();
    if (text.length > budget) text = text.slice(0, budget) + '\n[... truncated by budget]';
    return { text, chars: text.length };
  } finally {
    fs.closeSync(fd);
  }
}

function resolvePointer(index, fromDir, target) {
  const candidates = [target, path.join(fromDir, target)].map(p => path.normalize(p));
  for (const c of candidates) {
    const f = index.files.find(x => x.path === c);
    if (f) return f;
  }
  return null;
}

function retrieve(index, query) {
  const queryTerms = tokenize(query);
  const ranked = rank(index, queryTerms);
  if (ranked.length === 0) return { queryTerms, results: [], candidates: [] };

  const results = [];
  let budget = EXCERPT_CHAR_BUDGET;
  const top = ranked[0];
  const read = readSection(top.file, top.sec, budget);
  budget -= read.chars;
  results.push({ ...top, excerpt: read.text });

  // Follow local pointers from the winning section: if it references another
  // indexed file, pull that file's best-matching section too (one hop).
  if (top.sec && POINTER_DEPTH > 0) {
    for (const ptr of top.sec.pointers.local.slice(0, 3)) {
      if (budget < 500) break;
      const target = resolvePointer(index, path.dirname(top.file.path), ptr);
      if (!target || target.path === top.file.path) continue;
      const best = target.sections
        .map(sec => ({ sec, s: score(queryTerms, { title: sec.title, path: target.path, keywords: sec.keywords }) }))
        .sort((a, b) => b.s - a.s)[0];
      if (!best || best.s <= 0) continue;
      const r = readSection(target, best.sec, Math.min(budget, 2000));
      budget -= r.chars;
      results.push({ file: target, sec: best.sec, score: best.s, excerpt: r.text, via: top.file.path });
    }
  }
  return { queryTerms, results, candidates: ranked.slice(0, 5) };
}

function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(argv.filter(a => a.startsWith('--')));
  const query = argv.filter(a => !a.startsWith('--')).join(' ').trim();
  if (!query) {
    console.error('usage: node brain/brain.js [--list|--json] "your question"');
    process.exit(1);
  }

  const index = loadIndex();
  const t0 = process.hrtime.bigint();
  const { queryTerms, results, candidates } = retrieve(index, query);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;

  const loc = r => `${r.file.path}:${r.sec ? r.sec.line : 1}`;

  if (flags.has('--json')) {
    console.log(JSON.stringify({ query, queryTerms, tookMs: +ms.toFixed(1), results: results.map(r => ({
      location: loc(r), title: r.sec ? r.sec.title : r.file.title, score: +r.score.toFixed(1),
      via: r.via, excerpt: r.excerpt,
    })), candidates: candidates.map(c => ({ location: loc(c), title: c.sec ? c.sec.title : c.file.title, score: +c.score.toFixed(1) })) }, null, 2));
    return;
  }

  console.log(`query terms: ${queryTerms.join(', ')}   (${ms.toFixed(1)}ms)\n`);
  if (results.length === 0) {
    console.log('No match in the index. Try other words, or rebuild: node brain/scan.js');
    return;
  }

  console.log('candidates (scored without opening files):');
  for (const c of candidates) {
    console.log(`  ${c.score.toFixed(1).padStart(6)}  ${loc(c)}  ${c.sec ? c.sec.title : c.file.title}`);
  }

  if (flags.has('--list')) return;

  let returnedChars = 0;
  for (const r of results) {
    returnedChars += r.excerpt.length;
    console.log(`\n=== ${loc(r)} — ${r.sec ? r.sec.title : r.file.title}${r.via ? `  (pointer from ${r.via})` : ''} ===`);
    console.log(r.excerpt);
  }

  const wholeFileBytes = [...new Set(results.map(r => r.file))].reduce((n, f) => n + f.bytes, 0);
  console.log(`\n--- cost: ~${estTokens(returnedChars)} tokens returned; reading the whole file(s) would be ~${estTokens(wholeFileBytes)} tokens (${(100 - 100 * returnedChars / Math.max(wholeFileBytes, 1)).toFixed(0)}% saved) ---`);
}

main();
