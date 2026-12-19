// Reconnaissance hors ligne de caractères tracés au doigt.
// On compare le tracé (traits dans l'ordre) aux lignes médianes des traits des caractères
// HSK 1 (données Make Me a Hanzi, préparées dans public/hw.json par scripts/build-data.mjs).
// Principe : chaque trait est rééchantillonné en N points, le caractère entier est normalisé
// (centré, mis à l'échelle), puis on aligne les traits dessinés sur ceux du candidat par
// programmation dynamique (un trait oublié ou en trop coûte une pénalité). Les candidats sont
// classés du plus proche au plus éloigné : l'utilisateur choisit dans la liste.

export const N = 12;
const SKIP = 0.42;   // pénalité d'un trait manquant ou en trop
const JOIN = 0.10;   // petite pénalité quand deux traits du modèle sont tracés d'un seul geste
const DIR_W = 0.6;   // poids de la direction du trait

export function resample(pts, n = N) {
  if (!pts.length) return [];
  if (pts.length === 1) return Array(n).fill(pts[0]);
  const seg = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); total += d; }
  if (total === 0) return Array(n).fill(pts[0]);
  const out = [pts[0]]; const step = total / (n - 1);
  let i = 0, acc = 0;
  for (let k = 1; k < n - 1; k++) {
    const target = k * step;
    while (i < seg.length - 1 && acc + seg[i] < target) { acc += seg[i]; i++; }
    const t = seg[i] ? (target - acc) / seg[i] : 0;
    out.push([pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1])]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Centre le caractère et le ramène à une taille 1 (plus grande dimension).
export function normalize(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const size = Math.max(x1 - x0, y1 - y0, 1e-6);
  return strokes.map(s => s.map(([x, y]) => [(x - cx) / size, (y - cy) / size]));
}

function strokeDist(a, b) {
  let d = 0;
  for (let i = 0; i < N; i++) d += Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1]);
  d /= N;
  // direction globale du trait (du début à la fin)
  const va = [a[N - 1][0] - a[0][0], a[N - 1][1] - a[0][1]], vb = [b[N - 1][0] - b[0][0], b[N - 1][1] - b[0][1]];
  const la = Math.hypot(...va), lb = Math.hypot(...vb);
  if (la > 0.05 && lb > 0.05) d += DIR_W * 0.5 * (1 - (va[0] * vb[0] + va[1] * vb[1]) / (la * lb)) * 0.5;
  return d;
}

// Alignement des traits dans l'ordre (programmation dynamique).
// Un trait dessiné peut aussi correspondre à deux traits consécutifs du modèle liés (écriture rapide).
function align(A, B, BJ) {
  const n = A.length, m = B.length;
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  D[0][0] = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const v = D[i][j]; if (v === Infinity) continue;
    if (i < n && j < m) D[i + 1][j + 1] = Math.min(D[i + 1][j + 1], v + strokeDist(A[i], B[j]));
    if (i < n && j + 1 < m) D[i + 1][j + 2] = Math.min(D[i + 1][j + 2], v + strokeDist(A[i], BJ[j]) * 2.0 + JOIN);
    if (i < n) D[i + 1][j] = Math.min(D[i + 1][j], v + SKIP);
    if (j < m) D[i][j + 1] = Math.min(D[i][j + 1], v + SKIP);
  }
  return D[n][m] / Math.max(n, m);
}

let model = null;
// data : { chars: "我你…", strokes: [[[x,y]*N]*nTraits] } (coordonnées des données, y vers le haut)
export function setModel(data) {
  const chars = [...data.chars];
  model = chars.map((c, i) => {
    const s = normalize(data.strokes[i]);
    return { c, s, j: s.slice(0, -1).map((st, k) => resample([...st, ...s[k + 1]])) };
  });
}
export async function loadModel(url = 'hw.json') {
  if (!model) setModel(await (await fetch(url)).json());
  return model;
}

/**
 * strokes : traits dessinés, en coordonnées « y vers le haut » (comme les données).
 * prefer : ensemble de caractères à favoriser légèrement (mots appris).
 * Renvoie les k meilleurs candidats [{ c, score }].
 */
export function recognize(strokes, k = 8, prefer = null) {
  if (!model || !strokes.length) return [];
  const A = normalize(strokes.filter(s => s.length).map(s => resample(s)));
  const n = A.length;
  const res = [];
  for (const cand of model) {
    const m = cand.s.length;
    if (n - m > 2 || m - n > Math.max(3, Math.round(m * 0.45))) continue;
    let score = align(A, cand.s, cand.j);
    if (prefer && prefer.has(cand.c)) score *= 0.93;
    res.push({ c: cand.c, score });
  }
  res.sort((a, b) => a.score - b.score);
  return res.slice(0, k);
}
