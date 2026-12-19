// Génère src/data/hsk1.json et public/strokes/<car>.json (tracés Hanzi Writer, hors ligne).
// Calcule aussi l'ordre d'apprentissage et les leçons.
// Usage : node scripts/build-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pinyin as pinyinPro } from 'pinyin-pro';
const require = createRequire(import.meta.url);
const root = path.dirname(new URL(import.meta.url).pathname);
const LESSON_SIZE = 8;

// Colonnes : 汉字 | pinyin | français | rang de fréquence (1 = le plus fréquent)
const rows = fs.readFileSync(path.join(root, 'hsk1_fr.tsv'), 'utf8')
  .split('\n').filter(l => l.trim()).map(l => l.split('\t'));
const dataDir = path.dirname(require.resolve('hanzi-writer-data/package.json'));
const strokeCount = {};
const charOf = c => {
  const src = path.join(dataDir, `${c}.json`);
  if (!fs.existsSync(src)) return null;
  if (!(c in strokeCount)) strokeCount[c] = JSON.parse(fs.readFileSync(src, 'utf8')).strokes.length;
  return src;
};

// Découpe notre pinyin (tons du fichier, sandhi compris) en syllabes,
// en s'appuyant sur pinyin-pro pour trouver les frontières.
const base = s => s.replace(/[ǖǘǚǜü]/g, 'v').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/ü/g, 'v').toLowerCase();
function syllables(hanzi, py) {
  const clean = py.replace(/[\s'’-]/g, '');
  if ([...hanzi].length === 1) return [clean];
  let arr = pinyinPro(hanzi, { type: 'array', toneType: 'none', v: true });
  if (base(arr.join('')) !== base(clean) && hanzi.endsWith('儿')) arr = [...arr.slice(0, -2), arr[arr.length - 2] + 'r'];
  if (base(arr.join('')) !== base(clean)) { console.warn('Découpage impossible :', hanzi, py); return [clean]; }
  const letters = [...clean]; const out = []; let i = 0;
  for (const a of arr) { out.push(letters.slice(i, i + a.length).join('')); i += a.length; }
  return out;
}

const words = rows.map(([hanzi, pinyin, fr, freq], id) => {
  const chars = [...hanzi];
  chars.forEach(charOf);
  return { id, hanzi, pinyin, syl: syllables(hanzi, pinyin), fr, freq: Math.min(+freq || 20000, 20000), strokes: chars.reduce((a, c) => a + (strokeCount[c] || 10), 0) };
});

// ---- Ordre d'apprentissage ----
// Coût d'un mot = traits des caractères PAS ENCORE appris + pénalité de rareté.
// Un mot dont les caractères sont déjà connus (学 -> 学生) devient donc « bon marché ».
// À chaque étape on prend le mot le moins coûteux : on avance du plus facile/utile au plus dur.
const known = new Set();
const remaining = new Set(words.map(w => w.id));
const order = [];
const cost = w => {
  const newChars = [...new Set(w.hanzi)].filter(c => !known.has(c));
  const newStrokes = newChars.reduce((a, c) => a + (strokeCount[c] || 10), 0);
  const rarity = 2.6 * Math.log2(w.freq + 1);
  // limiter l'arrivée de mots « gratuits » mais rares, et les mots à 3 nouveaux caractères
  return newStrokes + rarity + (newChars.length > 1 ? 3 * (newChars.length - 1) : 0) + (newChars.length === 0 ? 4 : 0);
};
while (remaining.size) {
  let best = null, bestC = Infinity;
  for (const id of remaining) { const c = cost(words[id]); if (c < bestC) { bestC = c; best = id; } }
  remaining.delete(best);
  order.push(best);
  [...words[best].hanzi].forEach(c => known.add(c));
}
order.forEach((id, rank) => { words[id].rank = rank; words[id].lesson = Math.floor(rank / LESSON_SIZE) + 1; });

fs.mkdirSync(path.join(root, '../src/data'), { recursive: true });
fs.writeFileSync(path.join(root, '../src/data/hsk1.json'), JSON.stringify(words));

const outDir = path.join(root, '../public/strokes');
fs.mkdirSync(outDir, { recursive: true });
const missing = [];
for (const c of new Set(words.flatMap(w => [...w.hanzi]))) {
  const src = charOf(c);
  if (src) fs.copyFileSync(src, path.join(outDir, `${c}.json`)); else missing.push(c);
}
// Modèle de reconnaissance du tracé libre : lignes médianes de chaque trait, rééchantillonnées.
const resampleN = (pts, n = 12) => {
  const seg = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
  if (!total) return Array(n).fill(pts[0]);
  const out = [pts[0]]; const step = total / (n - 1); let i = 0, acc = 0;
  for (let k = 1; k < n - 1; k++) {
    const target = k * step;
    while (i < seg.length - 1 && acc + seg[i] < target) { acc += seg[i]; i++; }
    const t = seg[i] ? (target - acc) / seg[i] : 0;
    out.push([pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1])]);
  }
  out.push(pts[pts.length - 1]);
  return out.map(([x, y]) => [Math.round(x), Math.round(y)]);
};
const hwChars = [...new Set(words.flatMap(w => [...w.hanzi]))].filter(c => charOf(c));
const hw = { chars: hwChars.join(''), strokes: hwChars.map(c => JSON.parse(fs.readFileSync(charOf(c), 'utf8')).medians.map(m => resampleN(m))) };
fs.writeFileSync(path.join(root, '../public/hw.json'), JSON.stringify(hw));

const nLessons = Math.ceil(words.length / LESSON_SIZE);
console.log(`${words.length} mots, ${Object.keys(strokeCount).length} caractères, ${nLessons} leçons, manquants : ${missing.join(' ') || 'aucun'}`);
if (process.argv.includes('--show')) {
  for (let l = 1; l <= nLessons; l++) console.log(l, order.slice((l - 1) * LESSON_SIZE, l * LESSON_SIZE).map(i => words[i].hanzi).join(' '));
}
