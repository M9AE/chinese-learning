// Génère src/data/hsk1.json et public/strokes/<car>.json (tracés Hanzi Writer, hors ligne).
// Usage : node scripts/build-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.dirname(new URL(import.meta.url).pathname);
const rows = fs.readFileSync(path.join(root, 'hsk1_fr.tsv'), 'utf8')
  .split('\n').filter(l => l.trim()).map(l => l.split('\t'));
const words = rows.map(([hanzi, pinyin, fr], i) => ({ id: i, hanzi, pinyin, fr }));
fs.mkdirSync(path.join(root, '../src/data'), { recursive: true });
fs.writeFileSync(path.join(root, '../src/data/hsk1.json'), JSON.stringify(words));
const dataDir = path.dirname(require.resolve('hanzi-writer-data/package.json'));
const outDir = path.join(root, '../public/strokes');
fs.mkdirSync(outDir, { recursive: true });
const chars = new Set(words.flatMap(w => [...w.hanzi]));
const missing = [];
for (const c of chars) {
  const src = path.join(dataDir, `${c}.json`);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(outDir, `${c}.json`));
  else missing.push(c);
}
console.log(`${words.length} mots, ${chars.size} caractères, manquants : ${missing.join(' ') || 'aucun'}`);
