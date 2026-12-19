// Zone de tracé libre avec barre de propositions (comme un clavier manuscrit).
import { loadModel, recognize } from './handwriting.js';

/**
 * Monte un pavé de tracé dans `el`.
 * opts : { size, prefer: Set de caractères à favoriser, onPick(char) }
 * Renvoie { clear(), destroy() }
 */
export function mountHwPad(el, opts) {
  const size = opts.size || 280;
  const dpr = window.devicePixelRatio || 1;
  el.innerHTML = `
    <div class="hw-cands"><span class="hw-hint">Trace un caractère…</span></div>
    <div class="hw-wrap" style="width:${size}px;height:${size}px">
      <canvas class="hw-canvas" width="${size * dpr}" height="${size * dpr}" style="width:${size}px;height:${size}px"></canvas>
    </div>
    <div class="hw-tools"><button type="button" class="tool hw-undo">↶ Trait</button><button type="button" class="tool hw-clear">Effacer le tracé</button></div>`;
  const canvas = el.querySelector('canvas'), ctx = canvas.getContext('2d');
  const cands = el.querySelector('.hw-cands');
  ctx.scale(dpr, dpr);
  let strokes = [], cur = null, timer = null, ready = false;
  loadModel().then(() => { ready = true; update(); }).catch(() => { cands.innerHTML = '<span class="hw-hint">Reconnaissance indisponible</span>'; });

  function grid() {
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = '#e3c9bf'; ctx.lineWidth = 1; ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(size / 2, 0); ctx.lineTo(size / 2, size); ctx.moveTo(0, size / 2); ctx.lineTo(size, size / 2);
    ctx.moveTo(0, 0); ctx.lineTo(size, size); ctx.moveTo(size, 0); ctx.lineTo(0, size);
    ctx.stroke(); ctx.setLineDash([]);
  }
  function draw() {
    grid();
    ctx.strokeStyle = '#1d1b19'; ctx.lineWidth = Math.max(6, size / 34); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of [...strokes, ...(cur ? [cur] : [])]) {
      if (!s.length) continue;
      ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]);
      for (const p of s.slice(1)) ctx.lineTo(p[0], p[1]);
      if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1]);
      ctx.stroke();
    }
  }
  // coordonnées écran -> repère des données (y vers le haut, carré de 1024)
  const toModel = s => s.map(([x, y]) => [x / size * 1024, 900 - y / size * 1024]);
  function update() {
    if (!strokes.length) { cands.innerHTML = '<span class="hw-hint">Trace un caractère, puis touche-le ci-dessus</span>'; return; }
    if (!ready) return;
    const res = recognize(strokes.map(toModel), 8, opts.prefer);
    cands.innerHTML = res.map(r => `<button type="button" class="hw-cand" data-c="${r.c}">${r.c}</button>`).join('') || '<span class="hw-hint">Aucune proposition</span>';
  }
  const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); cur = [pos(e)]; draw(); });
  canvas.addEventListener('pointermove', e => { if (!cur) return; const p = pos(e), q = cur[cur.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 2) { cur.push(p); draw(); } });
  const end = () => { if (!cur) return; strokes.push(cur); cur = null; draw(); clearTimeout(timer); timer = setTimeout(update, 60); };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  cands.addEventListener('click', e => { const b = e.target.closest('.hw-cand'); if (!b) return; opts.onPick?.(b.dataset.c); api.clear(); });
  el.querySelector('.hw-undo').addEventListener('click', () => { strokes.pop(); draw(); update(); });
  el.querySelector('.hw-clear').addEventListener('click', () => api.clear());
  const api = {
    clear() { strokes = []; cur = null; draw(); update(); },
    destroy() { clearTimeout(timer); el.innerHTML = ''; },
  };
  draw(); update();
  return api;
}
