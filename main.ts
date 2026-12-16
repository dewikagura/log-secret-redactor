// Fastest log secret redactor.
//
// The input is valid UTF-8, but every character the three patterns can
// match is ASCII, so the text is handled as latin1: one byte per
// character, non-ASCII bytes pass through untouched, and the output is
// byte-for-byte the input apart from the replacements.
//
// Pass order matters and is kept exactly: keys, then emails on the
// result, then cards on that result. The key and card patterns are
// fast as regular expressions (literal prefixes / digit groups), but
// the email pattern is not: its local-part and domain classes make
// the engine try a match at almost every position. The email pass is
// therefore anchored on '@' hops instead, reproducing the pattern's
// leftmost, greedy semantics by hand:
//   - the local part is the maximal run of local characters ending
//     at the '@' (bounded by the previous match, never overlapping);
//   - the domain run is maximal, and the winning dot is the rightmost
//     one with at least two letters right after it, which is where
//     the greedy domain class backtracks to;
//   - the final label then takes every consecutive letter.
// Output is assembled from slices around matches only.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const LOCAL = new Uint8Array(256);
const DOMAIN = new Uint8Array(256);
const LETTER = new Uint8Array(256);
for (let c = 48; c <= 57; c++) { LOCAL[c] = 1; DOMAIN[c] = 1; }
for (let c = 65; c <= 90; c++) { LOCAL[c] = 1; DOMAIN[c] = 1; LETTER[c] = 1; }
for (let c = 97; c <= 122; c++) { LOCAL[c] = 1; DOMAIN[c] = 1; LETTER[c] = 1; }
for (const c of [46, 95, 37, 43, 45]) LOCAL[c] = 1; // . _ % + -
DOMAIN[46] = 1; // .
DOMAIN[45] = 1; // -

function redactEmails(s: string): string {
  let at = s.indexOf('@');
  if (at < 0) return s;
  const n = s.length;
  const parts: string[] = [];
  let last = 0;
  while (at >= 0) {
    let left = at;
    while (left > last && LOCAL[s.charCodeAt(left - 1)]) left--;
    if (left === at) {
      at = s.indexOf('@', at + 1);
      continue;
    }
    let domainEnd = at + 1;
    while (domainEnd < n && DOMAIN[s.charCodeAt(domainEnd)]) domainEnd++;
    let end = -1;
    for (let p = domainEnd - 1; p >= at + 2; p--) {
      if (
        s.charCodeAt(p) === 46 &&
        p + 2 < domainEnd &&
        LETTER[s.charCodeAt(p + 1)] &&
        LETTER[s.charCodeAt(p + 2)]
      ) {
        end = p + 3;
        while (end < domainEnd && LETTER[s.charCodeAt(end)]) end++;
        break;
      }
    }
    if (end < 0) {
      at = s.indexOf('@', at + 1);
      continue;
    }
    parts.push(s.slice(last, left), '[EMAIL]');
    last = end;
    at = s.indexOf('@', end);
  }
  if (parts.length === 0) return s;
  parts.push(s.slice(last));
  return parts.join('');
}

const KEY_PATTERN = /(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g;
const CARD_PATTERN = /\b(?:\d{4}[- ]?){3}\d{4}\b/g;

const inDir = process.argv[2] || '/input';
const outDir = process.argv[3] || '/output';
const name = readdirSync(inDir)[0];
const text = readFileSync(inDir + '/' + name, 'latin1');
// On the 1.8 MB practice log this pipeline takes roughly a tenth of
// the CPU of the three plain regex replaces (the email pattern is
// the expensive one), with identical output bytes.
const out = redactEmails(text.replace(KEY_PATTERN, '[KEY]')).replace(
  CARD_PATTERN,
  '[CARD]',
);
mkdirSync(outDir, { recursive: true });
writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), out, 'latin1');
