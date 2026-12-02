// Outils de langue : nettoyage/comparaison du français, tons du pinyin.

// Retire les précisions entre parenthèses qui contiennent des caractères chinois
// (ex. « ici (这儿) ») : en compréhension elles donneraient la réponse.
export const frClean = fr => fr.replace(/\s*\([^)]*[一-鿿][^)]*\)/g, '').trim();

const ARTICLES = /\b(le|la|les|l|un|une|des|du|de|d|se|s)\b/g;
function norm(s, dropArticles) {
  let t = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/\(.*?\)/g, ' ').replace(/\.\.\.|…/g, ' ')
    .replace(/[’']/g, ' ').replace(/[^a-z0-9 ]/g, ' ');
  if (dropArticles) t = t.replace(ARTICLES, ' ');
  return t.replace(/\s+/g, ' ').trim();
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const close = (a, b) => {
  if (!a || !b) return false;
  if (a === b) return true;
  const L = Math.max(a.length, b.length);
  return L >= 4 && lev(a, b) <= (L >= 9 ? 2 : 1);
};

// La réponse tapée correspond-elle à l'un des sens (séparés par « ; » ou « , ») ?
export function matchFr(input, fr) {
  const alts = fr.split(/[;,]/).map(s => s.trim()).filter(Boolean);
  for (const alt of alts) {
    for (const drop of [true, false]) {
      const a = norm(input, drop), b = norm(alt, drop);
      if (close(a, b)) return true;
    }
  }
  return false;
}

// ---------- Tons ----------
const MARKS = { '̄': 1, '́': 2, '̌': 3, '̀': 4 };
const MARK_OF = { 1: '̄', 2: '́', 3: '̌', 4: '̀' };
export function toneOf(syl) {
  for (const ch of syl.normalize('NFD')) if (MARKS[ch]) return MARKS[ch];
  return 5; // ton neutre
}
export function toneless(syl) {
  return syl.normalize('NFD').replace(/[̄́̌̀]/g, '').normalize('NFC');
}
// Place la marque de ton selon la règle : a ou e d'abord, puis o dans « ou », sinon la dernière voyelle.
export function withTone(base, tone) {
  if (tone === 5) return base;
  const s = base.toLowerCase();
  let i = s.indexOf('a');
  if (i < 0) i = s.indexOf('e');
  if (i < 0) i = s.indexOf('ou');
  if (i < 0) { for (let k = s.length - 1; k >= 0; k--) if ('aeiouü'.includes(s[k])) { i = k; break; } }
  if (i < 0) return base;
  return (base.slice(0, i + 1) + MARK_OF[tone] + base.slice(i + 1)).normalize('NFC');
}

// ---------- Comparaison de la parole reconnue ----------
import { pinyin as pinyinPro } from 'pinyin-pro';
const keepHan = s => (s || '').replace(/[^一-鿿]/g, '');
// Tons attendus du mot (notre pinyin, sandhi compris) ; 5 = neutre.
function expectedTones(w) { return w.syl.map(toneOf); }
function recTones(txt) {
  return pinyinPro(txt, { type: 'array', toneType: 'num' }).map(p => { const m = p.match(/(\d)$/); return m ? (+m[1] || 5) : 5; });
}
const sylBase = s => toneless(s).replace(/ü/g, 'v').toLowerCase().replace(/r$/, '');
/**
 * Compare les transcriptions reconnues au mot attendu.
 * Renvoie { level: 'exact' | 'homophone' | 'tones' | 'miss' | 'none', heard, heardPinyin }
 *  - exact     : les bons caractères ont été reconnus
 *  - homophone : autres caractères, même prononciation (ex. 他 / 她)
 *  - tones     : mêmes syllabes, mais tons différents
 *  - miss      : autre chose
 */
export function compareSpeech(w, matches) {
  const raw = (matches || []).map(keepHan).filter(Boolean);
  if (!raw.length) return { level: 'none' };
  // mot en « -儿 » (erhua) : on accepte aussi la forme sans 儿 (哪儿 / 哪)
  const hz = w.syl.length < [...w.hanzi].length ? w.hanzi.replace(/儿$/, '') : w.hanzi;
  const L = [...hz].length;
  // Les mots d'un seul caractère sont mal reconnus seuls : on accepte le mot répété
  // (« 了了 », « 你好你好 ») et, pour un seul caractère, le mot au milieu d'une courte phrase.
  const alts = [];
  for (const a of raw) {
    alts.push({ t: a, via: '' });
    const chars = [...a];
    if (chars.length > L && chars.length % L === 0) {
      const chunks = []; for (let i = 0; i < chars.length; i += L) chunks.push(chars.slice(i, i + L).join(''));
      const same = chunks.every(c => c === chunks[0]);
      if (same || chunks.includes(hz)) alts.push({ t: chunks.includes(hz) ? hz : chunks[0], via: same ? 'repeat' : 'inside' });
    }
    if (L === 1 && chars.length <= 4) chars.forEach(c => alts.push({ t: c, via: 'inside' }));
  }
  const pyOf = t => pinyinPro(t, { toneType: 'symbol' });
  const res = (level, a) => ({ level, heard: a.t, heardPinyin: pyOf(a.t), via: a.via, full: raw[0] });
  for (const a of alts) if (a.t === w.hanzi || a.t === hz) return res('exact', a);
  const target = w.syl.map(sylBase).join('');
  const exp = expectedTones(w);
  const SANDHI = new Set(['不', '一']);
  let tonesHit = null;
  for (const a of alts) {
    const bases = pinyinPro(a.t, { type: 'array', toneType: 'none', v: true }).map(s => s.replace(/r$/, ''));
    if (bases.join('') !== target.replace(/r$/, '')) continue;
    const got = recTones(a.t);
    const chars = [...w.hanzi];
    const ok = got.length === exp.length && got.every((t, i) => t === exp[i] || exp[i] === 5 || t === 5 || SANDHI.has(chars[i]));
    if (ok) return res('homophone', a);
    tonesHit ??= res('tones', a);
  }
  if (tonesHit) return tonesHit;
  return { level: 'miss', heard: raw[0], heardPinyin: pyOf(raw[0]) };
}

// ---------- Saisie du pinyin (tons par marques « bù » ou par chiffres « bu4 ») ----------
const MARK_TONE = { '\u0304': 1, '\u0301': 2, '\u030C': 3, '\u0300': 4 };
/**
 * Analyse une saisie pinyin. Renvoie { letters, digits: [{pos, tone}], marks: [{pos, tone}] }
 * letters : lettres sans tons (ü s'écrit v), positions comptées en lettres.
 */
export function parsePinyin(input) {
  const src = (input || '').toLowerCase().replace(/u:/g, 'ü').normalize('NFD');
  let letters = '';
  const digits = [], marks = [];
  for (const ch of src) {
    if (ch === '\u0308') { if (letters.endsWith('u')) letters = letters.slice(0, -1) + 'v'; continue; }
    if (MARK_TONE[ch]) { marks.push({ pos: letters.length - 1, tone: MARK_TONE[ch] }); continue; }
    if (/[0-5]/.test(ch)) { digits.push({ pos: letters.length, tone: +ch || 5 }); continue; }
    if (/[a-z]/.test(ch)) letters += ch === 'ü' ? 'v' : ch;
    // espaces, apostrophes, ponctuation : ignorés
  }
  return { letters, digits, marks };
}
const sylLetters = s => toneless(s).toLowerCase().replace(/ü/g, 'v').replace(/[^a-z]/g, '');
const SANDHI_TONES = { '不': [4, 2, 5], '一': [1, 2, 4, 5] };
/**
 * Compare une saisie pinyin à des syllabes attendues (avec tons).
 * chars : caractère de chaque syllabe (pour tolérer les sandhis de 不 et 一).
 * Renvoie { letters: bool, tones: [bool], ok: bool, given: bool (au moins un ton saisi) }
 */
export function matchPinyin(input, syls, chars = []) {
  const { letters, digits, marks } = parsePinyin(input);
  const target = syls.map(sylLetters);
  if (letters !== target.join('')) return { letters: false, tones: [], ok: false, given: false };
  const ends = []; let acc = 0; for (const t of target) { acc += t.length; ends.push(acc); }
  const sylAt = pos => ends.findIndex(e => pos < e);
  const user = syls.map(() => 0);
  const bad = new Set();
  for (const d of digits) {
    let k = ends.indexOf(d.pos);
    // erhua : « na3r » (chiffre avant le r final) est accepté comme « nar3 »
    if (k < 0) { const j = ends.indexOf(d.pos + 1); if (j >= 0 && target[j].endsWith('r') && target[j].length > 1) k = j; }
    if (k < 0) bad.add(Math.max(0, sylAt(d.pos))); else user[k] = d.tone;
  }
  for (const m of marks) { const k = sylAt(m.pos); if (k >= 0) user[k] = m.tone; }
  const tones = syls.map((s, i) => {
    if (bad.has(i)) return false;
    const t = toneOf(s), u = user[i] || 5;
    if (u === t) return true;
    const alt = SANDHI_TONES[chars[i]];
    return !!alt && alt.includes(u);
  });
  return { letters: true, tones, ok: tones.every(Boolean), given: digits.length + marks.length > 0 };
}
export const hasHan = s => /[\u4e00-\u9fff]/.test(s || '');
export const hanOnly = keepHan;

// « ni3hao3 » -> « nǐhǎo » (aperçu pendant la saisie)
export function numberedToMarks(input) {
  return (input || '').replace(/([a-zA-ZüÜvV:]+?)([1-5])/g, (m, syl, d) => {
    const base = syl.replace(/u:/gi, 'ü').replace(/v/g, 'ü').replace(/V/g, 'Ü');
    return +d === 5 ? base : withTone(base, +d);
  });
}
