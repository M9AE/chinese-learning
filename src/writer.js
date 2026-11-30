// Widget d'écriture : un carré 米字格 où l'on trace le caractère au doigt.
// Hanzi Writer vérifie chaque trait (forme, sens, ordre) ; on ajoute ici un diagnostic
// en français, dont la détection « bon trait mais dans le mauvais ordre ».
import HanziWriter from 'hanzi-writer';

const cache = new Map();
export function loadChar(c) {
  if (!cache.has(c)) {
    cache.set(c, fetch(`strokes/${encodeURIComponent(c)}.json`).then(r => {
      if (!r.ok) throw new Error('Tracé introuvable : ' + c);
      return r.json();
    }));
  }
  return cache.get(c);
}
const loader = (c, onLoad, onErr) => { loadChar(c).then(onLoad, onErr); };

export function gridSVG(size) {
  const s = size, h = s / 2;
  return `<svg class="grid" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" aria-hidden="true">
    <rect x="1" y="1" width="${s - 2}" height="${s - 2}" fill="none" stroke="var(--grid-strong)" stroke-width="2"/>
    <line x1="0" y1="0" x2="${s}" y2="${s}" stroke="var(--grid)" stroke-dasharray="6 6"/>
    <line x1="${s}" y1="0" x2="0" y2="${s}" stroke="var(--grid)" stroke-dasharray="6 6"/>
    <line x1="${h}" y1="0" x2="${h}" y2="${s}" stroke="var(--grid)" stroke-dasharray="6 6"/>
    <line x1="0" y1="${h}" x2="${s}" y2="${h}" stroke="var(--grid)" stroke-dasharray="6 6"/>
  </svg>`;
}

// Rééchantillonne une polyligne en n points régulièrement espacés.
function resample(pts, n = 16) {
  if (pts.length < 2) return Array(n).fill(pts[0] ?? { x: 0, y: 0 });
  const seg = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); seg.push(d); total += d; }
  const out = [pts[0]]; const step = total / (n - 1);
  let i = 0, acc = 0;
  for (let k = 1; k < n - 1; k++) {
    const target = k * step;
    while (i < seg.length - 1 && acc + seg[i] < target) { acc += seg[i]; i++; }
    const t = seg[i] ? (target - acc) / seg[i] : 0;
    out.push({ x: pts[i].x + t * (pts[i + 1].x - pts[i].x), y: pts[i].y + t * (pts[i + 1].y - pts[i].y) });
  }
  out.push(pts[pts.length - 1]);
  return out;
}
function dist(a, b) {
  const A = resample(a), B = resample(b);
  return A.reduce((s, p, i) => s + Math.hypot(p.x - B[i].x, p.y - B[i].y), 0) / A.length;
}
// Le trait dessiné ressemble-t-il à un AUTRE trait du caractère ? (=> erreur d'ordre)
function matchOtherStroke(data, drawn, expected) {
  let best = -1, bestD = Infinity;
  data.medians.forEach((m, i) => {
    const d = dist(drawn, m.map(([x, y]) => ({ x, y })));
    if (d < bestD) { bestD = d; best = i; }
  });
  const dExpected = dist(drawn, data.medians[expected].map(([x, y]) => ({ x, y })));
  if (best !== expected && bestD < 110 && bestD < dExpected * 0.6) return best;
  return -1;
}

/**
 * Lance l'exercice d'écriture d'un caractère.
 * opts: { size, outline, onStroke(msg, kind), onDone({mistakes, strokes, orderErrors, directionErrors}) }
 */
export async function quizChar(el, char, opts) {
  el.innerHTML = gridSVG(opts.size) + '<div class="writer-target"></div>';
  const target = el.querySelector('.writer-target');
  const data = await loadChar(char);
  const strokes = data.strokes.length;
  let orderErrors = 0, directionErrors = 0;
  const writer = HanziWriter.create(target, char, {
    width: opts.size, height: opts.size, padding: 8,
    showCharacter: false,
    showOutline: !!opts.outline,
    strokeColor: '#1d1b19',
    outlineColor: '#e4dccf',
    drawingColor: '#1d1b19',
    drawingWidth: Math.max(14, opts.size / 18),
    highlightColor: '#c8402c',
    strokeAnimationSpeed: 1.4,
    delayBetweenStrokes: 180,
    charDataLoader: loader,
  });
  const api = {
    writer, strokes,
    hint(i) { writer.highlightStroke(i ?? api.current); },
    current: 0,
    async animate() {
      writer.cancelQuiz();
      await writer.animateCharacter();
      writer.hideCharacter();
      start(api.current);
    },
    reveal() { writer.cancelQuiz(); writer.showCharacter(); },
    destroy() { try { writer.cancelQuiz(); } catch {} el.innerHTML = ''; },
  };
  let total = 0;
  function start(from = 0) {
    writer.quiz({
      quizStartStrokeNum: from,
      leniency: 1,
      showHintAfterMisses: opts.hintAfter ?? 3,
      acceptBackwardsStrokes: false,
      onCorrectStroke(s) {
        api.current = s.strokeNum + 1;
        opts.onStroke?.(`Trait ${s.strokeNum + 1}/${strokes} ✓`, 'ok');
      },
      onMistake(s) {
        total++;
        const n = s.strokeNum + 1;
        let msg;
        if (s.isBackwards) { directionErrors++; msg = `Trait ${n} : bonne forme mais dans le mauvais sens.`; }
        else {
          const other = matchOtherStroke(data, s.drawnPath.points, s.strokeNum);
          if (other > s.strokeNum) { orderErrors++; msg = `Ordre : tu as tracé le trait ${other + 1}, il faut d'abord le trait ${n}.`; }
          else if (other >= 0) { orderErrors++; msg = `Ce trait (${other + 1}) est déjà fait : on attend le trait ${n}.`; }
          else msg = `Trait ${n} incorrect (forme ou position).`;
        }
        if (s.mistakesOnStroke >= 3) msg += ' Indice affiché.';
        opts.onStroke?.(msg, 'ko');
      },
      onComplete() {
        opts.onDone?.({ mistakes: total, strokes, orderErrors, directionErrors });
      },
    });
  }
  start(0);
  return api;
}

// Animation de l'ordre des traits (fiche détail)
export function animateChar(el, char, size, loop = false) {
  el.innerHTML = gridSVG(size) + '<div class="writer-target"></div>';
  const w = HanziWriter.create(el.querySelector('.writer-target'), char, {
    width: size, height: size, padding: 6, showOutline: true, strokeColor: '#1d1b19',
    outlineColor: '#e4dccf', radicalColor: '#c8402c', strokeAnimationSpeed: 1.2, delayBetweenStrokes: 250,
    charDataLoader: loader,
  });
  if (loop) w.loopCharacterAnimation(); else w.animateCharacter();
  return w;
}

export function staticChar(el, char, size) {
  el.innerHTML = gridSVG(size) + '<div class="writer-target"></div>';
  return HanziWriter.create(el.querySelector('.writer-target'), char, {
    width: size, height: size, padding: 6, showOutline: false, strokeColor: '#1d1b19', charDataLoader: loader,
  });
}
