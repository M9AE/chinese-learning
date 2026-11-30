import './style.css';
import { App as CapApp } from '@capacitor/app';
import {
  WORDS, SKILLS, FUTURE_SKILLS, MAX_BOX, MASTERED_BOX, rec, grade, wordScore, stats, buildSession,
  distractors, getSettings, setSetting, resetProgress, exportProgress, importProgress,
} from './store.js';
import { quizChar, animateChar, staticChar, loadChar } from './writer.js';

const app = document.getElementById('app');
let cleanup = null;
const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nChars = w => [...w.hanzi].length;
const charsLabel = n => `${n} caractère${n > 1 ? 's' : ''}`;
const go = h => { location.hash = h; };

// ---------- Bouton retour Android ----------
try {
  CapApp.addListener('backButton', () => {
    if (location.hash && location.hash !== '#/' && location.hash !== '#') history.back();
    else CapApp.exitApp();
  });
} catch {}

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
}

function header(title, back = '#/') {
  return `<header class="bar"><a class="back" href="${back}" aria-label="Retour">‹</a><h1>${title}</h1><span></span></header>`;
}
function dots(box) {
  return `<span class="dots" aria-label="niveau ${box}/${MAX_BOX}">${Array.from({ length: MAX_BOX }, (_, i) => `<i class="${i < box ? 'on' : ''}"></i>`).join('')}</span>`;
}
function ring(pct, size = 116) {
  const r = size / 2 - 9, c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--line)" stroke-width="9" fill="none"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--red)" stroke-width="9" fill="none" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" class="ring-txt">${Math.round(pct * 100)}%</text>
  </svg>`;
}
function chips(name, options, value) {
  return `<div class="chips" data-name="${name}">${options.map(([v, l]) =>
    `<button class="chip ${String(v) === String(value) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
function bindChips(onChange) {
  $$('.chips').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    $$('.chip', g).forEach(x => x.classList.toggle('on', x === b));
    const raw = b.dataset.v; const v = /^\d+$/.test(raw) ? +raw : raw === 'true' ? true : raw === 'false' ? false : raw;
    onChange(g.dataset.name, v);
  }));
}

// ---------- Accueil ----------
function home() {
  const s = stats();
  app.innerHTML = `
  <header class="hero">
    <div class="brand">汉字<span>练习</span></div>
    <div class="sub">Objectif : maîtriser le HSK 1</div>
  </header>
  <section class="level card">
    ${ring(s.score)}
    <div class="level-info">
      <div class="level-title">Niveau de maîtrise HSK 1</div>
      <div class="level-row"><span>Écriture</span><b>${s['fr2zw.write'].mastered}</b><small>/ ${WORDS.length}</small></div>
      <div class="level-row"><span>QCM</span><b>${s['fr2zw.qcm'].mastered}</b><small>/ ${WORDS.length}</small></div>
      <div class="level-row"><span>Fiches</span><b>${s['fr2zw.cards'].mastered}</b><small>/ ${WORDS.length}</small></div>
    </div>
  </section>
  <nav class="menu">
    <a class="tile wide" href="#/list"><span class="ico">词</span><span class="t">Vocabulaire HSK 1</span><span class="d">${WORDS.length} mots · ta progression mot par mot</span></a>
    <a class="tile accent wide" href="#/trad"><span class="ico">译</span><span class="t">Traduction</span><span class="d">Français → chinois</span></a>
    <div class="tile off" aria-disabled="true"><span class="ico">听</span><span class="t">Compréhension</span><span class="d">Chinois → français · bientôt</span></div>
    <div class="tile off" aria-disabled="true"><span class="ico">问</span><span class="t">Questions</span><span class="d">Répondre en chinois · bientôt</span></div>
  </nav>
  <a class="foot-link" href="#/backup">Sauvegarde de la progression</a>`;
}

// ---------- Liste ----------
let listState = { q: '', filter: 'all' };
function list() {
  app.innerHTML = `${header('Vocabulaire HSK 1')}
  <div class="list-tools">
    <input class="search" type="search" placeholder="Chercher (français, pinyin, 汉字)" value="${esc(listState.q)}">
    ${chips('filter', [['all', 'Tous'], ['todo', 'À revoir'], ['new', 'Jamais vus'], ['done', 'Maîtrisés']], listState.filter)}
    <div class="legend"><span>Fiches</span><span>QCM</span><span>Écrit</span></div>
  </div>
  <ul class="words"></ul>`;
  const ul = $('.words');
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function draw() {
    const q = norm(listState.q.trim());
    const rows = WORDS.filter(w => {
      if (q && !(norm(w.fr).includes(q) || norm(w.pinyin).replace(/\s|'|-/g, '').includes(q.replace(/\s/g, '')) || w.hanzi.includes(listState.q.trim()))) return false;
      const sc = wordScore(w.id), seen = Object.keys(SKILLS).some(k => rec(k, w.id).last);
      if (listState.filter === 'new') return !seen;
      if (listState.filter === 'done') return rec('fr2zw.write', w.id).box >= MASTERED_BOX;
      if (listState.filter === 'todo') return seen && sc < 0.8;
      return true;
    });
    ul.innerHTML = rows.map(w => `
      <li><a href="#/word/${w.id}">
        <span class="hz">${w.hanzi}</span>
        <span class="mid"><span class="py">${esc(w.pinyin)}</span><span class="fr">${esc(w.fr)}</span></span>
        <span class="lv">${Object.keys(SKILLS).map(k => dots(rec(k, w.id).box)).join('')}</span>
      </a></li>`).join('') || '<li class="empty">Aucun mot.</li>';
  }
  draw();
  $('.search').addEventListener('input', e => { listState.q = e.target.value; draw(); });
  bindChips((_, v) => { listState.filter = v; draw(); });
}

// ---------- Détail d'un mot ----------
function word(id) {
  const w = WORDS[+id]; if (!w) return go('#/list');
  const size = Math.min(150, Math.floor((window.innerWidth - 60) / Math.min(nChars(w), 3)));
  const fmt = t => {
    if (!t) return '—';
    const d = Math.round((t - Date.now()) / 36e5);
    if (d <= 0) return 'maintenant';
    return d < 24 ? `dans ${d} h` : `dans ${Math.round(d / 24)} j`;
  };
  app.innerHTML = `${header('Fiche du mot', '#/list')}
  <section class="detail">
    <div class="anim-row">${[...w.hanzi].map((_, i) => `<div class="char-box" data-i="${i}" style="width:${size}px;height:${size}px"></div>`).join('')}</div>
    <button class="ghost replay">Rejouer l'ordre des traits</button>
    <div class="py big">${esc(w.pinyin)}</div>
    <div class="fr big">${esc(w.fr)}</div>
  </section>
  <section class="card skills">
    <h2>Français → chinois écrit</h2>
    ${Object.entries(SKILLS).map(([k, s]) => { const r = rec(k, w.id); return `
      <div class="skill-row"><span class="name">${s.label}</span>${dots(r.box)}
      <span class="meta">${r.ok}✓ ${r.ko}✗ · ${r.last ? 'révision ' + fmt(r.due) : 'jamais vu'}</span></div>`; }).join('')}
    ${FUTURE_SKILLS.map(f => `<div class="skill-row off"><span class="name">${f.label}</span><span class="meta">bientôt</span></div>`).join('')}
  </section>`;
  let writers = [];
  async function play() {
    writers = [];
    for (const [i, c] of [...w.hanzi].entries()) {
      const el = $(`.char-box[data-i="${i}"]`);
      el.innerHTML = '';
      const wr = animateChar(el, c, size);
      writers.push(wr);
      await new Promise(res => { const data = loadChar(c); data.then(d => setTimeout(res, d.strokes.length * 520 + 300)); });
      if (!document.body.contains(el)) return;
    }
  }
  play();
  $('.replay').addEventListener('click', play);
}

// ---------- Traduction ----------
function trad() {
  const st = getSettings();
  app.innerHTML = `${header('Traduction')}
  <p class="lead">Un mot français s'affiche : retrouve-le en chinois.</p>
  <a class="bubble wide" href="#/play/cards">
    <span class="ico">卡</span>
    <span><span class="t">Travailler la traduction</span><span class="d">Fiches : imagine le caractère, retourne la carte, note-toi.</span></span>
  </a>
  <div class="bubble-row">
    <a class="bubble" href="#/trad/ecrit"><span class="ico">写</span><span class="t">Chinois écrit</span><span class="d">QCM ou écriture au doigt</span></a>
    <div class="bubble off" aria-disabled="true"><span class="ico">说</span><span class="t">Chinois oral</span><span class="d">bientôt</span></div>
  </div>
  <section class="card settings">
    <h2>Séance</h2>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    <div class="set"><span>Sélection</span>${chips('pool', [['all', 'Tous'], ['single', '1 caractère'], ['errors', 'Mes erreurs']], st.pool)}</div>
  </section>`;
  bindChips(setSetting);
}

function tradEcrit() {
  const st = getSettings();
  app.innerHTML = `${header('Chinois écrit', '#/trad')}
  <p class="lead">Français → chinois écrit. Choisis ton niveau d'exigence.</p>
  <a class="bubble wide" href="#/play/qcm"><span class="ico">选</span>
    <span><span class="t">QCM</span><span class="d">Reconnaître le bon mot parmi 4 propositions.</span></span></a>
  <a class="bubble wide accent" href="#/play/write"><span class="ico">笔</span>
    <span><span class="t">Écriture libre</span><span class="d">Trace chaque caractère au doigt. Ordre et sens des traits vérifiés.</span></span></a>
  <section class="card settings">
    <h2>Options d'écriture</h2>
    <div class="set"><span>Contour du caractère</span>${chips('outline', [[false, 'Caché'], [true, 'Visible (guidé)']], st.outline)}</div>
    <div class="set"><span>Pinyin en indice</span>${chips('pinyin', [[false, 'Non'], [true, 'Oui']], st.pinyin)}</div>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    <div class="set"><span>Sélection</span>${chips('pool', [['all', 'Tous'], ['single', '1 caractère'], ['errors', 'Mes erreurs']], st.pool)}</div>
  </section>`;
  bindChips(setSetting);
}

// ---------- Séance ----------
const MODES = {
  cards: { skill: 'fr2zw.cards', title: 'Fiches', back: '#/trad' },
  qcm: { skill: 'fr2zw.qcm', title: 'QCM', back: '#/trad/ecrit' },
  write: { skill: 'fr2zw.write', title: 'Écriture libre', back: '#/trad/ecrit' },
};

function play(mode) {
  const M = MODES[mode]; if (!M) return go('#/');
  const st = getSettings();
  const items = buildSession(M.skill, st.size, st.pool);
  const results = [];
  let idx = 0, itemCleanup = null;
  app.innerHTML = `<header class="bar play-bar"><a class="back" href="${M.back}" aria-label="Quitter">✕</a>
    <div class="progress"><i></i></div><span class="count"></span></header><main class="stage"></main>`;
  const stage = $('.stage');
  if (!items.length) {
    stage.innerHTML = `<div class="empty-state"><div class="big-hz">好</div><p>Rien à travailler dans cette sélection pour l'instant.</p>
      <a class="btn" href="${M.back}">Changer la sélection</a></div>`;
    return;
  }
  function updateBar() {
    $('.progress i').style.width = `${(idx / items.length) * 100}%`;
    $('.count').textContent = `${Math.min(idx + 1, items.length)}/${items.length}`;
  }
  function next(correct, extra = {}) {
    const w = items[idx];
    grade(M.skill, w.id, correct);
    results.push({ w, correct, ...extra });
    idx++;
    itemCleanup?.(); itemCleanup = null;
    if (idx >= items.length) return summary();
    show();
  }
  function show() { updateBar(); itemCleanup = RENDER[mode](stage, items[idx], next) || null; }
  function summary() {
    $('.progress i').style.width = '100%';
    $('.count').textContent = '';
    const ok = results.filter(r => r.correct).length;
    stage.innerHTML = `<div class="summary">
      ${ring(ok / results.length, 130)}
      <h2>${ok} / ${results.length} réussis</h2>
      ${mode === 'write' ? `<p class="muted">Précision moyenne des traits : ${Math.round(100 * avg(results.map(r => r.accuracy ?? 0)))} %</p>` : ''}
      <ul class="res">${results.map(r => `<li class="${r.correct ? 'ok' : 'ko'}"><span class="hz">${r.w.hanzi}</span>
        <span class="mid"><span class="py">${esc(r.w.pinyin)}</span><span class="fr">${esc(r.w.fr)}</span></span>
        <span class="mark">${r.correct ? '✓' : '✗'}</span></li>`).join('')}</ul>
      <div class="actions"><a class="btn ghost" href="${M.back}">Terminer</a><button class="btn again">Nouvelle séance</button></div>
    </div>`;
    $('.again').addEventListener('click', () => render());
  }
  show();
  return () => itemCleanup?.();
}
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

const RENDER = {
  cards(stage, w, next) {
    stage.innerHTML = `
      <p class="instr">Imagine le mot en chinois, puis retourne la carte.</p>
      <div class="flip" role="button" tabindex="0" aria-label="Retourner la carte"><div class="card3d">
        <div class="face f-front"><div class="fr-prompt">${esc(w.fr)}</div><div class="hint">${charsLabel(nChars(w))} · touche pour retourner</div></div>
        <div class="face f-back"><div class="hz-big">${w.hanzi}</div><div class="py">${esc(w.pinyin)}</div><div class="fr small">${esc(w.fr)}</div></div>
      </div></div>
      <div class="actions verdict hidden"><button class="btn ko">J'avais faux</button><button class="btn ok">J'avais juste</button></div>`;
    let turning = false;
    $('.flip', stage).addEventListener('click', () => {
      if (turning) return; turning = true;
      const c = $('.card3d', stage), v = $('.verdict', stage);
      if (!c) return;
      c.classList.add('turning');
      setTimeout(() => {
        c.classList.toggle('flipped'); c.classList.remove('turning'); turning = false;
        v?.classList.remove('hidden');
      }, 170);
    });
    $('.ok', stage).addEventListener('click', () => next(true));
    $('.ko', stage).addEventListener('click', () => next(false));
  },

  qcm(stage, w, next) {
    const opts = [w, ...distractors(w)].sort(() => Math.random() - 0.5);
    stage.innerHTML = `
      <p class="instr">Quel est le mot chinois ?</p>
      <div class="prompt-card"><div class="fr-prompt">${esc(w.fr)}</div></div>
      <div class="options">${opts.map(o => `<button class="opt" data-id="${o.id}"><span class="hz">${o.hanzi}</span><span class="py">${esc(o.pinyin)}</span><span class="fr">${esc(o.fr)}</span></button>`).join('')}</div>
      <div class="actions hidden"><button class="btn next">Suivant</button></div>`;
    let timer;
    $('.options', stage).addEventListener('click', e => {
      const b = e.target.closest('.opt'); if (!b || stage.querySelector('.options.done')) return;
      const correct = +b.dataset.id === w.id;
      $('.options', stage).classList.add('done');
      $$('.opt', stage).forEach(x => { if (+x.dataset.id === w.id) x.classList.add('good'); });
      if (!correct) b.classList.add('bad');
      if (correct) timer = setTimeout(() => next(true), 1100);
      else { $('.actions', stage).classList.remove('hidden'); $('.next', stage).addEventListener('click', () => next(false)); }
    });
    return () => clearTimeout(timer);
  },

  write(stage, w, next) {
    const st = getSettings();
    const chars = [...w.hanzi];
    const size = Math.max(210, Math.min(window.innerWidth - 40, 330, window.innerHeight - 330));
    let ci = 0, quiz = null, totalMistakes = 0, totalStrokes = 0, orderErr = 0, dirErr = 0, helps = 0, gaveUp = false, done = false;
    stage.innerHTML = `
      <div class="prompt-card compact"><div class="fr-prompt">${esc(w.fr)}</div>
        <div class="hint">${charsLabel(chars.length)}${st.pinyin ? ` · <b>${esc(w.pinyin)}</b>` : ''}</div></div>
      <div class="slots">${chars.map((_, i) => `<div class="slot" data-i="${i}"></div>`).join('')}</div>
      <div class="pad" style="width:${size}px;height:${size}px"></div>
      <div class="feedback" aria-live="polite">Trace le 1er caractère.</div>
      <div class="tools">
        <button class="tool hint-btn">Indice</button>
        <button class="tool watch-btn">Voir l'ordre</button>
        <button class="tool give-btn">Je ne sais pas</button>
      </div>
      <div class="result hidden"></div>`;
    const pad = $('.pad', stage), fb = $('.feedback', stage);
    function markSlots() {
      $$('.slot', stage).forEach((s, i) => s.classList.toggle('cur', i === ci && !done));
    }
    async function startChar() {
      markSlots();
      quiz = await quizChar(pad, chars[ci], {
        size, outline: st.outline,
        onStroke(msg, kind) { fb.textContent = msg; fb.className = 'feedback ' + kind; },
        onDone(r) {
          totalMistakes += r.mistakes; totalStrokes += r.strokes; orderErr += r.orderErrors; dirErr += r.directionErrors;
          const slot = $(`.slot[data-i="${ci}"]`, stage);
          slot.classList.add('filled'); staticChar(slot, chars[ci], 52);
          ci++;
          if (ci < chars.length) {
            fb.textContent = `Bien ! Caractère ${ci + 1}/${chars.length}.`; fb.className = 'feedback ok';
            setTimeout(() => { if (!done) startChar(); }, 650);
          } else finish();
        },
      });
    }
    function finish() {
      done = true; markSlots();
      const mistakes = totalMistakes + helps;
      const accuracy = totalStrokes ? totalStrokes / (totalStrokes + mistakes) : 0;
      const allowed = Math.max(1, Math.floor(totalStrokes / 6));
      const correct = !gaveUp && mistakes <= allowed;
      $('.tools', stage).classList.add('hidden');
      fb.classList.add('hidden');
      const res = $('.result', stage);
      const details = gaveUp ? 'Réponse affichée : ce mot reviendra vite.' :
        `${totalStrokes} traits · ${totalMistakes} erreur${totalMistakes > 1 ? 's' : ''}` +
        (orderErr ? ` (dont ${orderErr} d'ordre)` : '') + (dirErr ? ` · ${dirErr} de sens` : '') +
        (helps ? ` · ${helps} aide${helps > 1 ? 's' : ''}` : '') + ` · précision ${Math.round(accuracy * 100)} %`;
      res.innerHTML = `<div class="verdict-line ${correct ? 'ok' : 'ko'}">${correct ? '✓ Bien écrit !' : '✗ À retravailler'}</div>
        <div class="answer"><span class="hz">${w.hanzi}</span><span class="py">${esc(w.pinyin)}</span></div>
        <div class="muted">${details}</div>
        <button class="btn next">Suivant</button>`;
      res.classList.remove('hidden');
      $('.next', res).addEventListener('click', () => next(correct, { accuracy: gaveUp ? 0 : accuracy }));
    }
    $('.hint-btn', stage).addEventListener('click', () => { if (!quiz) return; helps++; quiz.hint(); fb.textContent = `Trait ${quiz.current + 1} mis en évidence (compte comme une aide).`; fb.className = 'feedback'; });
    $('.watch-btn', stage).addEventListener('click', async () => { if (!quiz) return; helps += 2; fb.textContent = 'Regarde bien l\'ordre des traits… puis reprends.'; fb.className = 'feedback'; await quiz.animate(); });
    $('.give-btn', stage).addEventListener('click', () => {
      if (done) return; gaveUp = true; quiz?.reveal();
      chars.forEach((c, i) => { const s = $(`.slot[data-i="${i}"]`, stage); if (!s.classList.contains('filled')) { s.classList.add('filled', 'revealed'); staticChar(s, c, 52); } });
      if (quiz) { const el = pad; quiz.destroy(); animateChar(el, chars[Math.min(ci, chars.length - 1)], size); }
      finish();
    });
    startChar();
    return () => { done = true; quiz?.destroy(); };
  },
};

// ---------- Sauvegarde ----------
function backup() {
  app.innerHTML = `${header('Sauvegarde')}
  <section class="card">
    <h2>Exporter</h2><p class="muted">Copie ce texte et garde-le (note, mail…) pour restaurer ta progression plus tard.</p>
    <textarea class="exp" readonly>${esc(exportProgress())}</textarea>
    <button class="btn copy">Copier</button>
  </section>
  <section class="card">
    <h2>Importer</h2><textarea class="imp" placeholder="Colle ici une sauvegarde"></textarea>
    <button class="btn do-imp">Restaurer</button>
  </section>
  <section class="card"><h2>Réinitialiser</h2><button class="btn ko reset">Effacer toute la progression</button></section>`;
  $('.copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('.exp').value); toast('Copié'); }
    catch { $('.exp').select(); document.execCommand('copy'); toast('Copié'); }
  });
  $('.do-imp').addEventListener('click', () => {
    try { importProgress($('.imp').value); toast('Progression restaurée'); go('#/'); } catch (e) { toast('Sauvegarde invalide'); }
  });
  let armed = false;
  $('.reset').addEventListener('click', e => {
    if (!armed) { armed = true; e.target.textContent = 'Toucher encore pour confirmer'; return; }
    resetProgress(); toast('Progression effacée'); go('#/');
  });
}

// ---------- Routeur ----------
function render() {
  cleanup?.(); cleanup = null;
  const path = (location.hash.slice(1) || '/').split('?')[0];
  const parts = path.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (!parts.length) home();
  else if (parts[0] === 'list') list();
  else if (parts[0] === 'word') word(parts[1]);
  else if (parts[0] === 'trad' && parts[1] === 'ecrit') tradEcrit();
  else if (parts[0] === 'trad') trad();
  else if (parts[0] === 'play') cleanup = play(parts[1]) || null;
  else if (parts[0] === 'backup') backup();
  else home();
}
window.addEventListener('hashchange', render);
render();
