// Shared tokenizer + scoring used by scan.js (index build), brain.js (retrieval),
// and mirrored in dashboard.html (client-side search). Keep the three in sync.
'use strict';

// English + Spanish filler words (the workspace is bilingual).
const STOPWORDS = new Set((
  'a an and are as at be been but by can could did do does for from had has have how i if in into is it its ' +
  'me my no not of on or our so than that the their them then there these they this to up us was we were what ' +
  'when where which who why will with would you your please show find tell give get need want know about ' +
  'el la los las un una unos unas y o de del al en es son fue para por con sin que se su sus lo le les mi como ' +
  'cuando donde quien cual esta este estos estas hay muy mas pero si ya'
).split(/\s+/));

// Lowercase, split on non-alphanumerics, drop stopwords and short tokens,
// fold trivial plurals so "webhooks" matches "webhook".
function tokenize(text) {
  return String(text)
    .toLowerCase()
    .split(/[^a-z0-9áéíóúñü]+/i)
    .filter(t => t.length > 2 && !STOPWORDS.has(t))
    .map(t => (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) ? t.slice(0, -1) : t);
}

// Keyword map for a section, capped so the index stays small. Weights are
// log-damped term frequency so huge sections (e.g. a translation dictionary)
// can't outscore a precise title match by volume alone.
function keywordsOf(text, cap = 30) {
  // Larger sections keep more keywords (up to 120) so minority-language terms
  // aren't crowded out of e.g. the EN/ES translation dictionary.
  cap = Math.max(cap, Math.min(120, Math.floor(String(text).length / 800)));
  const freq = {};
  for (const t of tokenize(text)) freq[t] = (freq[t] || 0) + 1;
  return Object.fromEntries(
    Object.entries(freq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, cap)
      .map(([t, f]) => [t, +(1 + Math.log2(f)).toFixed(1)])
  );
}

// Score a query against a node without opening its file: exact keyword hits
// count full weight, prefix hits half, title/path hits are boosted.
function score(queryTerms, { title = '', path = '', keywords = {} }) {
  const titleTerms = new Set(tokenize(title));
  const pathTerms = new Set(tokenize(path));
  const kwEntries = Object.entries(keywords);
  let s = 0;
  for (const q of queryTerms) {
    if (titleTerms.has(q)) s += 8;
    if (pathTerms.has(q)) s += 5;
    if (keywords[q]) s += keywords[q];
    else {
      for (const [kw, w] of kwEntries) {
        if (kw.startsWith(q) || q.startsWith(kw)) { s += w / 2; break; }
      }
    }
  }
  return s;
}

const estTokens = chars => Math.ceil(chars / 4);

module.exports = { STOPWORDS, tokenize, keywordsOf, score, estTokens };
