import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('.', import.meta.url));
const { answers } = JSON.parse(readFileSync(DIR + 'answers.json', 'utf8'));
const allowed = new Set([
  // source numbers (normalized)
  '95','165','725','795','495','1400','2400','95000','165000','18','252','7','16','17','14','15','30','9','25','112','45',
]);
const re = /\d[\d.\s]*\d|\d/g;
const flagged = [];
for (const a of answers) {
  const text = a.reply || '';
  const matches = text.match(re) || [];
  const bad = [];
  for (const m of matches) {
    const norm = m.replace(/[.\s]/g, '');
    if (!allowed.has(norm)) bad.push({ token: m, ctx: text.slice(Math.max(0, text.indexOf(m) - 35), text.indexOf(m) + m.length + 25) });
  }
  if (bad.length) flagged.push({ id: a.id, bad });
}
console.log(JSON.stringify(flagged, null, 2));
console.log('answers with flagged numbers:', flagged.length);
