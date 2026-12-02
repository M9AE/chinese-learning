// Vérifie et compile la banque de dialogues : scripts/dialogues.txt -> src/data/dialogues.json
//
// Format d'une ligne (les mots sont séparés par des espaces, la ponctuation aussi) :
//   question | traduction || réponse 1 | traduction || réponse 2 | traduction ...
// Exemple :
//   书店 在 哪儿 ？ | Où est la librairie ? || 在 那儿 。 | Là-bas.
// Lignes vides et lignes commençant par # ignorées.
//
// Vérifications : chaque mot doit appartenir à la liste HSK 1 (scripts/hsk1_fr.tsv),
// questions en double, ponctuation finale. La « leçon » d'un dialogue = la leçon la plus
// avancée parmi ses mots : il devient disponible quand tous ses mots ont été appris.
// Usage : node scripts/build-dialogues.mjs [--stats]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.dirname(new URL(import.meta.url).pathname);
const WORDS = JSON.parse(fs.readFileSync(path.join(root, '../src/data/hsk1.json'), 'utf8'));
const byHz = new Map(WORDS.map(w => [w.hanzi, w]));
const PUNCT = new Set(['，', '。', '？', '！', '、', '：']);

const toneOf = s => { const d = s.normalize('NFD'); for (const [m, t] of [['̄', 1], ['́', 2], ['̌', 3], ['̀', 4]]) if (d.includes(m)) return t; return 5; };
const setTone = (syl, tone) => {
  const base = syl.normalize('NFD').replace(/[̄́̌̀]/g, '').normalize('NFC');
  const mark = { 1: '̄', 2: '́', 3: '̌', 4: '̀' }[tone];
  const s = base.toLowerCase();
  let i = s.indexOf('a'); if (i < 0) i = s.indexOf('e'); if (i < 0) i = s.indexOf('ou');
  if (i < 0) for (let k = s.length - 1; k >= 0; k--) if ('aeiouü'.includes(s[k])) { i = k; break; }
  return (base.slice(0, i + 1) + mark + base.slice(i + 1)).normalize('NFC');
};

// Pinyin d'une phrase à partir du pinyin de nos mots, avec les sandhis de 不 et 一.
function sentencePinyin(toks) {
  const parts = []; // {syl[], word}
  for (const t of toks) {
    if (PUNCT.has(t)) { parts.push({ punct: t }); continue; }
    parts.push({ syl: [...byHz.get(t).syl], hz: t });
  }
  const nextTone = i => { for (let j = i + 1; j < parts.length; j++) if (parts[j].syl) return toneOf(parts[j].syl[0]); return 0; };
  const NUM = new Set(['第', '十', '二', '三', '四', '五', '六', '七', '八', '九', '零', '百']);
  parts.forEach((p, i) => {
    if (!p.syl) return;
    const nt = nextTone(i), prev = parts[i - 1], next = parts[i + 1];
    // 去不去 / 是不是 : 不 entre deux verbes identiques -> ton neutre
    if (p.hz === '不' && prev?.hz && prev.hz === next?.hz) p.syl = ['bu'];
    else if (p.hz === '不' && nt === 4) p.syl = ['bú'];
    // 一 garde yī en fin de groupe, dans les nombres et les ordinaux (第一, 十一)
    if (p.hz === '一' && nt && !(prev?.hz && NUM.has(prev.hz)) && next?.syl) p.syl = [nt === 4 ? 'yí' : 'yì'];
  });
  // syllabes (avec sandhis) et caractère correspondant, pour corriger une réponse tapée en pinyin
  const syl = [], chars = [];
  for (const p of parts) if (p.syl) {
    const cs = [...p.hz];
    p.syl.forEach((sy, k) => { syl.push(sy); chars.push(cs[k] || cs[cs.length - 1]); });
  }
  let out = '';
  for (const p of parts) {
    if (p.punct) { out += { '，': ',', '。': '.', '？': '?', '！': '!', '、': ',', '：': ':' }[p.punct]; continue; }
    out += (out && !out.endsWith(' ') ? ' ' : '') + p.syl.join('');
  }
  out = out.replace(/([,.?!:])(?=\S)/g, '$1 ').trim();
  return { py: out.charAt(0).toUpperCase() + out.slice(1), syl, chars };
}

const lines = fs.readFileSync(path.join(root, 'dialogues.txt'), 'utf8').split('\n');
const errors = [], seen = new Map(), out = [];
lines.forEach((raw, n) => {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return;
  const blocks = line.split('||').map(b => b.split('|').map(s => s.trim()));
  if (blocks.some(b => b.length !== 2 || !b[0] || !b[1])) { errors.push(`L${n + 1} : format invalide`); return; }
  const sents = blocks.map(([zh, fr]) => {
    const toks = zh.split(/\s+/).filter(Boolean);
    const unknown = toks.filter(t => !PUNCT.has(t) && !byHz.has(t));
    if (unknown.length) errors.push(`L${n + 1} : hors HSK1 → ${unknown.join(' ')}   (${zh})`);
    if (!PUNCT.has(toks[toks.length - 1])) errors.push(`L${n + 1} : ponctuation finale manquante (${zh})`);
    return { toks, zh: toks.join(''), fr };
  });
  if (errors.length && errors[errors.length - 1].startsWith(`L${n + 1} :`)) return;
  const [q, ...answers] = sents;
  if (seen.has(q.zh)) { errors.push(`L${n + 1} : question en double (déjà L${seen.get(q.zh)}) ${q.zh}`); return; }
  seen.set(q.zh, n + 1);
  const words = [...new Set(sents.flatMap(s => s.toks.filter(t => !PUNCT.has(t))))].map(t => byHz.get(t));
  const lesson = Math.max(...words.map(w => w.lesson));
  const id = crypto.createHash('sha1').update(q.zh).digest('hex').slice(0, 8);
  const S = s => { const p = sentencePinyin(s.toks); return { zh: s.zh, toks: s.toks, py: p.py, syl: p.syl, sh: p.chars, fr: s.fr }; };
  out.push({ id, lesson, words: words.map(w => w.id), q: S(q), a: answers.map(S) });
});

if (errors.length) {
  console.error(`${errors.length} erreur(s) :\n` + errors.join('\n'));
  process.exit(1);
}
out.sort((a, b) => a.lesson - b.lesson);
fs.writeFileSync(path.join(root, '../src/data/dialogues.json'), JSON.stringify(out));
console.log(`${out.length} dialogues valides, ${out.reduce((a, d) => a + d.a.length, 0)} réponses.`);
if (process.argv.includes('--stats')) {
  const per = {}; out.forEach(d => { per[d.lesson] = (per[d.lesson] || 0) + 1; });
  let cum = 0; const row = [];
  for (let l = 1; l <= 64; l++) { cum += per[l] || 0; row.push(`${l}:${per[l] || 0}(${cum})`); }
  console.log(row.join(' '));
}
