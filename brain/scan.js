#!/usr/bin/env node
// scan.js — builds the reference map (brain/index.json) and the dashboard data
// bundle (brain/dashboard-data.js) by walking the workspace ONCE. Retrieval
// (brain.js) then scores against this map without opening files.
//
// Usage:
//   node brain/scan.js             rebuild the index
//   node brain/scan.js --if-stale  rebuild only if any indexed file changed
'use strict';

const fs = require('fs');
const path = require('path');
const { keywordsOf } = require('./lib');

const ROOT = path.resolve(__dirname, '..');
const INDEX_PATH = path.join(__dirname, 'index.json');
const DASH_DATA_PATH = path.join(__dirname, 'dashboard-data.js');

const SKIP_DIRS = new Set(['.git', 'node_modules']);
const SKIP_FILES = new Set(['brain/index.json', 'brain/dashboard-data.js']);
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.pdf', '.ico', '.webp']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = path.relative(ROOT, abs);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(abs, out);
    } else if (!SKIP_FILES.has(rel)) {
      out.push(rel);
    }
  }
  return out;
}

const lineAt = (src, offset) => src.slice(0, offset).split('\n').length;

// Local file references and external URLs found inside a section slice.
function pointersOf(slice) {
  const local = new Set();
  const external = new Set();
  const linkRe = /(?:href|src)=["']([^"'#]+)["']|\]\(([^)#\s]+)\)|(?:see|ver):?\s+([\w./-]+\.(?:md|html|js|json))/gi;
  let m;
  while ((m = linkRe.exec(slice))) {
    const target = (m[1] || m[2] || m[3] || '').trim();
    if (!target) continue;
    if (/^https?:\/\//i.test(target)) external.add(target.split('?')[0]);
    else if (!target.startsWith('data:') && /\.\w+$/.test(target)) local.add(target.replace(/^\.\//, ''));
  }
  const urlRe = /https?:\/\/[^\s"'<>)]+/g;
  while ((m = urlRe.exec(slice))) external.add(m[0].split('?')[0]);
  return { local: [...local], external: [...external].slice(0, 10) };
}

const stripTags = html => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z]+;/gi, ' ');

// Split a file into sections with byte offsets into the ORIGINAL source, so
// retrieval can read just one slice. HTML: headings in <body> plus each
// <script> block (that's where app logic like the decision engine lives).
// Markdown: heading-delimited. Everything else: one section.
function sectionize(rel, src) {
  const ext = path.extname(rel).toLowerCase();
  const sections = [];
  // start/end are stored as BYTE offsets (not char indexes) so brain.js can
  // fs.read exactly one slice — the sources contain multibyte Spanish text.
  const toByte = i => Buffer.byteLength(src.slice(0, i), 'utf8');
  const push = (title, start, end, kind) => {
    const slice = src.slice(start, end);
    const text = ext === '.html' && kind !== 'script' ? stripTags(slice) : slice;
    sections.push({
      title, kind, start: toByte(start), end: toByte(end), line: lineAt(src, start),
      keywords: keywordsOf(text),
      pointers: pointersOf(slice),
    });
  };

  if (ext === '.md') {
    const marks = [...src.matchAll(/^#{1,3}\s+(.+)$/gm)];
    if (marks.length === 0) { push(path.basename(rel), 0, src.length, 'doc'); return sections; }
    if (marks[0].index > 0) push('(intro)', 0, marks[0].index, 'doc');
    marks.forEach((m, i) => push(m[1].trim(), m.index, marks[i + 1] ? marks[i + 1].index : src.length, 'doc'));
  } else if (ext === '.html') {
    const headRe = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
    const marks = [];
    let m;
    while ((m = headRe.exec(src))) marks.push({ index: m.index, title: stripTags(m[2]).replace(/\s+/g, ' ').trim() });
    marks.forEach((mk, i) => push(mk.title || '(section)', mk.index, marks[i + 1] ? marks[i + 1].index : src.length, 'content'));
    const scriptRe = /<script[^>]*>([\s\S]*?)<\/script>/gi;
    while ((m = scriptRe.exec(src))) {
      const body = m[1];
      if (body.trim().length < 40) continue;
      const base = m.index;
      // Split big scripts on banner comments (// ==== \n // TITLE \n // ====)
      // so each logical block is its own retrievable section.
      const banners = [...body.matchAll(/\/\/\s*={8,}\s*\n\s*\/\/\s*(.+?)\s*\n\s*\/\/\s*={8,}/g)];
      if (banners.length >= 2) {
        banners.forEach((b, i) => {
          const start = base + b.index;
          const end = banners[i + 1] ? base + banners[i + 1].index : base + m[0].length;
          push(`script: ${b[1]}`, start, end, 'script');
        });
      } else {
        const names = [...body.matchAll(/(?:function|const|let)\s+([A-Za-z_$][\w$]*)/g)].map(x => x[1]).slice(0, 6);
        push(`script: ${names.join(', ') || 'inline'}`, base, base + m[0].length, 'script');
      }
    }
  } else {
    push(path.basename(rel), 0, src.length, ext === '.json' ? 'data' : 'code');
  }
  return sections;
}

function titleOf(rel, src, ext) {
  if (ext === '.html') { const m = src.match(/<title>([^<]+)<\/title>/i); if (m) return m[1].trim(); }
  if (ext === '.md') { const m = src.match(/^#\s+(.+)$/m); if (m) return m[1].trim(); }
  return path.basename(rel);
}

function buildIndex() {
  const files = [];
  for (const rel of walk(ROOT).sort()) {
    const abs = path.join(ROOT, rel);
    const stat = fs.statSync(abs);
    const ext = path.extname(rel).toLowerCase();
    if (BINARY_EXT.has(ext)) {
      files.push({
        path: rel, type: 'asset', bytes: stat.size, mtimeMs: stat.mtimeMs,
        title: path.basename(rel), keywords: keywordsOf(rel.replace(/[-_./]/g, ' ')), sections: [],
      });
      continue;
    }
    const src = fs.readFileSync(abs, 'utf8');
    files.push({
      path: rel, type: ext.slice(1) || 'text', bytes: stat.size, mtimeMs: stat.mtimeMs,
      title: titleOf(rel, src, ext),
      keywords: keywordsOf(ext === '.html' ? stripTags(src) : src, 40),
      sections: sectionize(rel, src),
    });
  }
  return { version: 1, generatedAt: new Date().toISOString(), root: ROOT, files };
}

function readJsonIfExists(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function listSkills() {
  const dir = path.join(ROOT, '.claude', 'skills');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap(name => {
    const f = path.join(dir, name, 'SKILL.md');
    if (!fs.existsSync(f)) return [];
    const src = fs.readFileSync(f, 'utf8');
    const desc = (src.match(/^description:\s*(.+)$/m) || [])[1] || '';
    return [{ name, description: desc.trim(), path: path.relative(ROOT, f) }];
  });
}

function main() {
  if (process.argv.includes('--if-stale')) {
    const existing = readJsonIfExists(INDEX_PATH);
    if (existing) {
      const fresh = walk(ROOT).every(rel => {
        const f = existing.files.find(x => x.path === rel);
        return f && Math.abs(fs.statSync(path.join(ROOT, rel)).mtimeMs - f.mtimeMs) < 1;
      });
      const noneRemoved = existing.files.every(f => fs.existsSync(path.join(ROOT, f.path)));
      if (fresh && noneRemoved) { console.log('index fresh — skipping rebuild'); return; }
    }
  }

  const t0 = process.hrtime.bigint();
  const index = buildIndex();
  fs.writeFileSync(INDEX_PATH, JSON.stringify(index, null, 1));

  const data = {
    index,
    applications: readJsonIfExists(path.join(__dirname, 'applications.json')) || [],
    routines: readJsonIfExists(path.join(__dirname, 'routines.json')) || [],
    skills: listSkills(),
  };
  fs.writeFileSync(DASH_DATA_PATH, 'window.BRAIN_DATA = ' + JSON.stringify(data) + ';\n');

  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const nSections = index.files.reduce((n, f) => n + f.sections.length, 0);
  console.log(`indexed ${index.files.length} files, ${nSections} sections in ${ms.toFixed(0)}ms`);
  console.log(`wrote ${path.relative(ROOT, INDEX_PATH)} and ${path.relative(ROOT, DASH_DATA_PATH)}`);
}

main();
