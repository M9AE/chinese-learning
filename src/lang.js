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
