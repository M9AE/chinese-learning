import './style.css';
import { App as CapApp } from '@capacitor/app';
import {
  WORDS, SKILLS, GROUPS, FUTURE_SKILLS, writtenScore, oralScore, MAX_BOX, MASTERED_BOX, rec, grade, wordScore, stats, buildSession,
  distractors, getSettings, setSetting, resetProgress, exportProgress, importProgress,
  BY_RANK, LESSON_COUNT, lessonWords, isLearned, markLearned, learnedCount, lessonState, currentLesson,
  dueReview, nextDue, DIALOGUES, QA_SKILLS, QA_UNLOCK_LESSON, qaUnlocked, availableDialogues, buildDialogueSession,
  buildSentenceSession, availableSentences,
} from './store.js';
import { quizChar, animateChar, staticChar, loadChar } from './writer.js';
import { speak } from './tts.js';
import { mountHwPad } from './hwpad.js';
import { frClean, matchFr, toneOf, toneless, withTone, compareSpeech, matchPinyin, numberedToMarks, hasHan } from './lang.js';
import { PROVIDERS, aiConfigured, gradeWithAI, gradeTranslationWithAI, gradeOffline, testAI } from './ai.js';
import { listen, stopListening, sttMessage } from './stt.js';

const app = document.getElementById('app');
let cleanup = null;
const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nChars = w => [...w.hanzi].length;
const charsLabel = n => `${n} caractère${n > 1 ? 's' : ''}`;
const go = h => { location.hash = h; };
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- Bouton retour Android ----------
try {
  CapApp.addListener('backButton', () => {
    if (location.hash && location.hash !== '#/' && location.hash !== '#') history.back();
    else CapApp.exitApp();
  });
} catch {}

function toast(msg, ms = 2200) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

// ---------- Prononciation ----------
let ttsWarned = false;
function say(text) {
  speak(text, getSettings().rate || 0.8).catch(() => {
    if (ttsWarned) return; ttsWarned = true;
    toast('Son indisponible pour ce mot.', 3000);
  });
}
const sayBtn = (w, cls = '') => sayText(w.hanzi, cls);
// Français affiché dans les exercices FR -> chinois (les précisions sont en français, sans pinyin ni caractère).
const frAsk = w => w.fr;
const sayText = (text, cls = '') => `<button class="say ${cls}" data-say="${esc(text)}" aria-label="Écouter">🔊</button>`;
app.addEventListener('click', e => { const b = e.target.closest('.say'); if (b) { e.stopPropagation(); say(b.dataset.say); } });
const autoSay = w => { if (getSettings().sound) say(w.hanzi); };

function header(title, back = '#/') {
  return `<header class="bar"><a class="back" href="${back}" aria-label="Retour">‹</a><h1>${title}</h1><span></span></header>`;
}
function dots(box) {
  return `<span class="dots" aria-label="niveau ${box}/${MAX_BOX}">${Array.from({ length: MAX_BOX }, (_, i) => `<i class="${i < box ? 'on' : ''}"></i>`).join('')}</span>`;
}
function ring(pct, size = 116, label) {
  const r = size / 2 - 9, c = 2 * Math.PI * r;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--line)" stroke-width="9" fill="none"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--red)" stroke-width="9" fill="none" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" class="ring-txt">${label ?? Math.round(pct * 100) + '%'}</text>
  </svg>`;
}
function bar(pct) { return `<span class="minibar"><i style="width:${Math.round(pct * 100)}%"></i></span>`; }
function chips(name, options, value) {
  return `<div class="chips" data-name="${name}">${options.map(([v, l]) =>
    `<button class="chip ${String(v) === String(value) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
}
function bindChips(onChange) {
  $$('.chips').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    $$('.chip', g).forEach(x => x.classList.toggle('on', x === b));
    const raw = b.dataset.v; const v = /^\d+(\.\d+)?$/.test(raw) ? +raw : raw === 'true' ? true : raw === 'false' ? false : raw;
    onChange(g.dataset.name, v);
  }));
}
const POOL_CHIPS = [['learned', 'Mots appris'], ['single', 'Appris · 1 car.'], ['errors', 'Mes erreurs'], ['lessons', 'Par leçon…'], ['all', 'Tous (506)']];
const QA_POOL_CHIPS = [['learned', 'Disponibles'], ['errors', 'Mes erreurs'], ['lessons', 'Par leçon…'], ['all', `Tous (${DIALOGUES.length})`]];

// Bloc « Sélection » + grille de leçons (visible quand « Par leçon… » est choisi)
function selectionBlock(st, key = 'pool', options = POOL_CHIPS) {
  const sel = new Set(st.lessons || []);
  return `<div class="set"><span>Sélection</span>${chips(key, options, st[key] || 'learned')}</div>
    <div class="lesson-pick ${st[key] === 'lessons' ? '' : 'hidden'}">
      <div class="lp-head"><span class="lp-sum">${lessonSummary(st.lessons)}</span>
        <button class="lp-cur">Leçon en cours</button><button class="lp-none">Aucune</button></div>
      <div class="lp-grid">${Array.from({ length: LESSON_COUNT }, (_, i) => {
        const n = i + 1, done = lessonState(n).done;
        return `<button class="lp ${sel.has(n) ? 'on' : ''} ${done ? 'done' : ''}" data-n="${n}">${n}</button>`;
      }).join('')}</div>
    </div>`;
}
function lessonSummary(ls = []) {
  if (!ls.length) return 'Touche les leçons à travailler';
  const s = [...ls].sort((a, b) => a - b);
  return `Leçon${s.length > 1 ? 's' : ''} ${s.join(', ')} · ${s.reduce((a, n) => a + lessonWords(n).length, 0)} mots`;
}
// Relie les puces de réglage et la grille de leçons
function bindSettings() {
  bindChips((k, v) => {
    setSetting(k, v);
    if (k === 'pool' || k === 'qaPool') $('.lesson-pick')?.classList.toggle('hidden', v !== 'lessons');
  });
  const pick = $('.lesson-pick'); if (!pick) return;
  const refresh = () => {
    const sel = new Set(getSettings().lessons || []);
    $$('.lp', pick).forEach(b => b.classList.toggle('on', sel.has(+b.dataset.n)));
    $('.lp-sum', pick).textContent = lessonSummary(getSettings().lessons);
  };
  pick.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    let ls = [...(getSettings().lessons || [])];
    if (b.classList.contains('lp')) { const n = +b.dataset.n; ls = ls.includes(n) ? ls.filter(x => x !== n) : [...ls, n]; }
    if (b.classList.contains('lp-cur')) ls = [currentLesson()];
    if (b.classList.contains('lp-none')) ls = [];
    setSetting('lessons', ls); refresh();
  });
}

const PINYIN_TIP = `<section class="card tip">
  <h2>Astuce : taper le pinyin</h2>
  <p>Écris le ton avec un <b>chiffre après chaque syllabe</b> : <code>bu4</code> → bù, <code>ni3 hao3</code> → nǐ hǎo, <code>ma1 ma5</code> → māma.
  Ton neutre : <code>5</code> ou pas de chiffre. Pour ü, tape <code>v</code> : <code>lv4</code> → lǜ, <code>nv3</code> → nǚ.
  Les espaces sont facultatifs, et les tons avec accents (bù) marchent aussi.</p>
</section>`;

// ---------- Accueil ----------
function home() {
  const s = stats(), n = learnedCount(), cur = currentLesson(), cs = lessonState(cur);
  app.innerHTML = `
  <header class="hero">
    <div class="brand">汉字<span>练习</span></div>
    <div class="sub">Objectif : maîtriser le HSK 1</div>
  </header>
  <section class="level card">
    ${ring(n / WORDS.length, 116, n)}
    <div class="level-info">
      <div class="level-title">Mots appris <small class="muted">/ ${WORDS.length}</small></div>
      <div class="level-row"><span>Maîtrise globale</span><b>${Math.round(s.score * 100)} %</b></div>
      <div class="level-row"><span>Écriture maîtrisée</span><b>${s['fr2zw.write'].mastered}</b></div>
      <div class="level-row"><span>Compréhension écrite</span><b>${s['zw2fr.qcm'].mastered}</b></div>
      <div class="level-row"><span>Compréhension orale</span><b>${s['zo2fr.qcm'].mastered}</b></div>
      <div class="level-row"><span>Mots dits à l'oral</span><b>${s['fr2zo.say'].mastered}</b></div>
    </div>
  </section>
  <nav class="menu">
    ${reviewTile()}
    <a class="tile accent wide" href="#/learn/${cur}"><span class="ico">学</span><span class="t">${n ? 'Continuer' : 'Commencer'} : leçon ${cur}</span>
      <span class="d">${lessonWords(cur).map(w => w.hanzi).join(' ')}${cs.learned ? ` · ${cs.learned}/${cs.total} vus` : ''}</span></a>
    <a class="tile wide" href="#/list"><span class="ico">词</span><span class="t">Vocabulaire</span><span class="d">${LESSON_COUNT} leçons, du plus facile au plus difficile</span></a>
    <a class="tile ${n ? '' : 'dim'}" href="#/trad"><span class="ico">译</span><span class="t">Traduction</span><span class="d">Français → chinois · écrit et oral</span></a>
    <a class="tile ${n ? '' : 'dim'}" href="#/comp"><span class="ico">读</span><span class="t">Compréhension</span><span class="d">Chinois → français · lu et entendu</span></a>
    ${qaTile()}
  </nav>
  <div class="foot-links"><a href="#/settings">Réglages</a> · <a href="#/backup">Sauvegarde</a></div>`;
}
function fmtDelay(t) {
  const h = Math.max(0, Math.round((t - Date.now()) / 36e5));
  return h < 1 ? "moins d'une heure" : h < 24 ? `${h} h` : `${Math.round(h / 24)} j`;
}
function reviewTile() {
  const { total } = dueReview(0), nd = nextDue();
  if (!total && !nd) return '';
  return `<a class="tile wide review ${total ? '' : 'calm'}" href="#/review"><span class="ico">复</span>
    <span class="t">Révisions du jour${total ? ` <b class="badge">${total}</b>` : ''}</span>
    <span class="d">${total ? 'Mots arrivés à échéance, tous exercices confondus' : `Rien à réviser · prochaine révision dans ${fmtDelay(nd)}`}</span></a>`;
}
function qaTile() {
  if (!qaUnlocked()) {
    const done = Array.from({ length: QA_UNLOCK_LESSON }, (_, i) => lessonState(i + 1).done).filter(Boolean).length;
    return `<a class="tile wide dim" href="#/qa"><span class="ico">问</span><span class="t">Questions</span><span class="d">Dialogues · débloqués après la leçon ${QA_UNLOCK_LESSON} (${done}/${QA_UNLOCK_LESSON})</span></a>`;
  }
  return `<a class="tile wide" href="#/qa"><span class="ico">问</span><span class="t">Questions</span><span class="d">${availableDialogues().length} dialogues disponibles · lire, écouter, répondre</span></a>`;
}

// ---------- Vocabulaire : parcours en leçons ----------
function lessons() {
  const cur = currentLesson();
  app.innerHTML = `${header('Vocabulaire')}
  <div class="tabs"><a class="on" href="#/list">Leçons</a><a href="#/words">Tous les mots</a></div>
  <p class="lead">Les mots sont classés du plus facile et utile au plus difficile. Chaque leçon réutilise les caractères déjà vus.</p>
  <ul class="lessons">${Array.from({ length: LESSON_COUNT }, (_, i) => {
    const n = i + 1, st = lessonState(n), ws = lessonWords(n);
    return `<li class="${n === cur ? 'cur' : ''} ${st.done ? 'done' : ''}"><a href="#/lesson/${n}">
      <span class="num">${st.done ? '✓' : n}</span>
      <span class="mid"><span class="lt">Leçon ${n}${n === cur ? ' · en cours' : ''}</span><span class="lhz">${ws.map(w => w.hanzi).join(' ')}</span></span>
      <span class="lprog">${st.learned}/${st.total}${bar(st.score)}</span></a></li>`;
  }).join('')}</ul>`;
  setTimeout(() => $('.lessons li.cur')?.scrollIntoView({ block: 'center' }), 0);
}

function lesson(n) {
  n = +n; if (!(n >= 1 && n <= LESSON_COUNT)) return go('#/list');
  const ws = lessonWords(n), st = lessonState(n);
  app.innerHTML = `${header('Leçon ' + n, '#/list')}
  <section class="card lesson-head">
    <div class="lhz big">${ws.map(w => w.hanzi).join(' ')}</div>
    <div class="muted">${st.learned}/${st.total} mots vus · maîtrise ${Math.round(st.score * 100)} %</div>
    <a class="btn" href="#/learn/${n}">${st.done ? 'Réviser cette leçon' : st.learned ? 'Continuer la leçon' : 'Apprendre cette leçon'}</a>
  </section>
  <section class="card practice">
    <h2>S'exercer sur cette leçon</h2>
    <div class="chips">${[['cards', 'Fiches FR→中'], ['qcm', 'QCM'], ['fpy', 'Pinyin FR→'], ['write', 'Écriture'], ['ccards', 'Fiches 中→FR'], ['cqcm', 'Sens'], ['tones', 'Tons'], ['cpy', 'Pinyin'], ['oqcm', 'Écoute'], ['say', 'Dire']]
      .map(([m, l]) => `<a class="chip" href="#/play/${m}?lesson=${n}">${l}</a>`).join('')}</div>
  </section>
  <ul class="words">${ws.map(wordRow).join('')}</ul>
  <div class="actions">${n > 1 ? `<a class="btn ghost" href="#/lesson/${n - 1}">‹ Leçon ${n - 1}</a>` : ''}${n < LESSON_COUNT ? `<a class="btn ghost" href="#/lesson/${n + 1}">Leçon ${n + 1} ›</a>` : ''}</div>`;
}

function wordRow(w) {
  return `<li class="${isLearned(w.id) ? '' : 'unseen'}"><a href="#/word/${w.id}">
    <span class="hz">${w.hanzi}</span>
    <span class="mid"><span class="py">${esc(w.pinyin)}</span><span class="fr">${esc(w.fr)}</span></span>
    <span class="lv2">${bar(writtenScore(w.id))}${bar(oralScore(w.id))}</span>
  </a></li>`;
}

let listState = { q: '', filter: 'all' };
function allWords() {
  app.innerHTML = `${header('Vocabulaire')}
  <div class="tabs"><a href="#/list">Leçons</a><a class="on" href="#/words">Tous les mots</a></div>
  <div class="list-tools">
    <input class="search" type="search" placeholder="Chercher (français, pinyin, 汉字)" value="${esc(listState.q)}">
    ${chips('filter', [['all', 'Tous'], ['learned', 'Appris'], ['todo', 'À revoir'], ['new', 'Pas vus'], ['done', 'Maîtrisés']], listState.filter)}
    <div class="legend"><span>Écrit</span><span>Oral</span></div>
  </div>
  <ul class="words"></ul>`;
  const ul = $('.words');
  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function draw() {
    const q = norm(listState.q.trim());
    const rows = BY_RANK.filter(w => {
      if (q && !(norm(w.fr).includes(q) || norm(w.pinyin).replace(/\s|'|-/g, '').includes(q.replace(/\s/g, '')) || w.hanzi.includes(listState.q.trim()))) return false;
      const f = listState.filter;
      if (f === 'new') return !isLearned(w.id);
      if (f === 'learned') return isLearned(w.id);
      if (f === 'done') return rec('fr2zw.write', w.id).box >= MASTERED_BOX;
      if (f === 'todo') return isLearned(w.id) && wordScore(w.id) < 0.8;
      return true;
    });
    ul.innerHTML = rows.map(wordRow).join('') || '<li class="empty">Aucun mot.</li>';
  }
  draw();
  $('.search').addEventListener('input', e => { listState.q = e.target.value; draw(); });
  bindChips((_, v) => { listState.filter = v; draw(); });
}

// Animation des caractères d'un mot, l'un après l'autre
function animBoxes(w, size) {
  return `<div class="anim-row">${[...w.hanzi].map((_, i) => `<div class="char-box" data-i="${i}" style="width:${size}px;height:${size}px"></div>`).join('')}</div>`;
}
async function playAnim(root, w, size) {
  for (const [i, c] of [...w.hanzi].entries()) {
    const el = $(`.char-box[data-i="${i}"]`, root); if (!el) return;
    animateChar(el, c, size);
    const d = await loadChar(c);
    await wait(d.strokes.length * 520 + 300);
    if (!document.body.contains(el)) return;
  }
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
  app.innerHTML = `${header('Fiche du mot', `#/lesson/${w.lesson}`)}
  <section class="detail">
    ${animBoxes(w, size)}
    <button class="ghost replay">Rejouer l'ordre des traits</button>
    <div class="py big">${esc(w.pinyin)} ${sayBtn(w)}</div>
    <div class="fr big">${esc(w.fr)}</div>
    <div class="muted">Leçon ${w.lesson} · ${w.strokes} traits</div>
    <a class="btn trace-link" href="#/trace/${w.id}">S'entraîner à tracer</a>
  </section>
  ${Object.entries(GROUPS).map(([g, title]) => `<section class="card skills">
    <h2>${title}</h2>
    ${Object.entries(SKILLS).filter(([, s]) => s.group === g).map(([k, s]) => { const r = rec(k, w.id); return `
      <div class="skill-row"><span class="name">${s.label}</span>${dots(r.box)}
      <span class="meta">${r.ok}✓ ${r.ko}✗ · ${r.last ? 'révision ' + fmt(r.due) : 'jamais vu'}</span></div>`; }).join('')}
  </section>`).join('')}
  <section class="card skills">
    <h2>Bientôt</h2>
    ${FUTURE_SKILLS.map(f => `<div class="skill-row off"><span class="name">${f.label}</span><span class="meta">bientôt</span></div>`).join('')}
  </section>`;
  const replay = () => playAnim(app, w, size);
  replay();
  $('.replay').addEventListener('click', replay);
}

// ---------- Traduction ----------
function trad() {
  const st = getSettings();
  app.innerHTML = `${header('Traduction')}
  <p class="lead">Un mot français s'affiche : retrouve-le en chinois. Par défaut, seuls tes mots appris sont proposés.</p>
  <a class="bubble wide" href="#/play/cards">
    <span class="ico">卡</span>
    <span><span class="t">Travailler la traduction</span><span class="d">Fiches : imagine le caractère, retourne la carte, note-toi.</span></span>
  </a>
  <div class="bubble-row">
    <a class="bubble" href="#/trad/ecrit"><span class="ico">写</span><span class="t">Chinois écrit</span><span class="d">QCM ou écriture au doigt</span></a>
    <a class="bubble" href="#/trad/oral"><span class="ico">说</span><span class="t">Chinois oral</span><span class="d">Dire le mot au micro</span></a>
  </div>
  <section class="card settings">
    <h2>Séance</h2>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    ${selectionBlock(st)}
    <div class="set"><span>Prononciation automatique</span>${chips('sound', [[true, 'Oui'], [false, 'Non']], st.sound)}</div>
  </section>`;
  bindSettings();
}

function tradEcrit() {
  const st = getSettings();
  app.innerHTML = `${header('Chinois écrit', '#/trad')}
  <p class="lead">Français → chinois écrit. Choisis ton niveau d'exigence.</p>
  <a class="bubble wide" href="#/play/qcm"><span class="ico">选</span>
    <span><span class="t">QCM</span><span class="d">Reconnaître le bon mot parmi 4 propositions.</span></span></a>
  <a class="bubble wide" href="#/play/fpy"><span class="ico">拼</span>
    <span><span class="t">Pinyin</span><span class="d">Écrire le mot en pinyin, tons compris (ni3 hao3).</span></span></a>
  <a class="bubble wide" href="#/tr/w"><span class="ico">句</span>
    <span><span class="t">Phrases à traduire</span><span class="d">Une phrase française à écrire en chinois : pinyin, 汉字 ou tracé. ${sentenceCount()}</span></span></a>
  <a class="bubble wide accent" href="#/play/write"><span class="ico">笔</span>
    <span><span class="t">Écriture libre</span><span class="d">Trace chaque caractère au doigt. Ordre et sens des traits vérifiés.</span></span></a>
  <section class="card settings">
    <h2>Options d'écriture</h2>
    <div class="set"><span>Contour du caractère</span>${chips('outline', [[false, 'Caché'], [true, 'Visible (guidé)']], st.outline)}</div>
    <div class="set"><span>Pinyin en indice</span>${chips('pinyin', [[false, 'Non'], [true, 'Oui']], st.pinyin)}</div>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    ${selectionBlock(st)}
  </section>
  ${PINYIN_TIP}`;
  bindSettings();
}

// ---------- Compréhension ----------
function comp() {
  const st = getSettings();
  app.innerHTML = `${header('Compréhension')}
  <p class="lead">Un mot chinois s'affiche : retrouve son sens et sa prononciation. Par défaut, seuls tes mots appris sont proposés.</p>
  <a class="bubble wide" href="#/play/ccards">
    <span class="ico">卡</span>
    <span><span class="t">Travailler la compréhension</span><span class="d">Fiches : lis le caractère, dis-toi le sens et le pinyin, retourne la carte.</span></span>
  </a>
  <div class="bubble-row">
    <a class="bubble" href="#/comp/ecrit"><span class="ico">读</span><span class="t">Chinois écrit</span><span class="d">Sens, saisie, tons</span></a>
    <a class="bubble" href="#/comp/oral"><span class="ico">听</span><span class="t">Chinois oral</span><span class="d">Écouter et comprendre</span></a>
  </div>
  <section class="card settings">
    <h2>Séance</h2>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    ${selectionBlock(st)}
    <div class="set"><span>Prononciation automatique</span>${chips('sound', [[true, 'Oui'], [false, 'Non']], st.sound)}</div>
  </section>`;
  bindSettings();
}

function compEcrit() {
  const st = getSettings();
  app.innerHTML = `${header('Chinois écrit', '#/comp')}
  <p class="lead">Chinois écrit → français. Du plus simple au plus exigeant.</p>
  <a class="bubble wide" href="#/play/cqcm"><span class="ico">选</span>
    <span><span class="t">QCM du sens</span><span class="d">Choisir la bonne traduction parmi 4.</span></span></a>
  <a class="bubble wide" href="#/play/ctype"><span class="ico">打</span>
    <span><span class="t">Saisie en français</span><span class="d">Taper le sens toi-même. Les petites fautes de frappe sont tolérées.</span></span></a>
  <a class="bubble wide accent" href="#/play/tones"><span class="ico">声</span>
    <span><span class="t">Pinyin & tons</span><span class="d">Retrouver le ton de chaque syllabe (1, 2, 3, 4 ou neutre).</span></span></a>
  <a class="bubble wide" href="#/play/cpy"><span class="ico">拼</span>
    <span><span class="t">Taper le pinyin</span><span class="d">Écrire la prononciation complète, tons compris (ni3 hao3).</span></span></a>
  <section class="card settings">
    <h2>Options</h2>
    <div class="set"><span>Pinyin à côté du caractère (QCM, saisie du sens)</span>${chips('cpinyin', [[false, 'Non'], [true, 'Oui']], st.cpinyin)}</div>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    ${selectionBlock(st)}
  </section>
  ${PINYIN_TIP}`;
  bindSettings();
}

const RATE_CHIPS = [[0.8, 'Normale'], [0.55, 'Lente']];
function compOral() {
  const st = getSettings();
  app.innerHTML = `${header('Chinois oral', '#/comp')}
  <p class="lead">Chinois oral → français. Le mot est prononcé, sans le voir écrit.</p>
  <a class="bubble wide" href="#/play/ocards"><span class="ico">卡</span>
    <span><span class="t">Fiches audio</span><span class="d">Écoute, comprends, retourne la carte.</span></span></a>
  <a class="bubble wide" href="#/play/oqcm"><span class="ico">听</span>
    <span><span class="t">QCM à l'écoute</span><span class="d">Choisir le sens parmi 4 traductions.</span></span></a>
  <a class="bubble wide accent" href="#/play/ohz"><span class="ico">音</span>
    <span><span class="t">Son → caractère</span><span class="d">Reconnaître le caractère entendu parmi 4.</span></span></a>
  <section class="card settings">
    <h2>Options</h2>
    <div class="set"><span>Vitesse de la voix</span>${chips('rate', RATE_CHIPS, st.rate)}</div>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    ${selectionBlock(st)}
  </section>`;
  bindSettings();
}

function tradOral() {
  const st = getSettings();
  app.innerHTML = `${header('Chinois oral', '#/trad')}
  <p class="lead">Français → chinois oral. Touche le micro et dis le mot en chinois.</p>
  <a class="bubble wide" href="#/play/repeat"><span class="ico">跟</span>
    <span><span class="t">Répéter après l'écoute</span><span class="d">Écoute le mot, lis-le, répète-le : idéal pour débuter.</span></span></a>
  <a class="bubble wide accent" href="#/play/say"><span class="ico">说</span>
    <span><span class="t">Dire le mot</span><span class="d">Un mot français s'affiche : prononce-le en chinois.</span></span></a>
  <a class="bubble wide" href="#/tr/o"><span class="ico">句</span>
    <span><span class="t">Phrases à dire</span><span class="d">Une phrase française à dire en chinois au micro. ${sentenceCount()}</span></span></a>
  <section class="card settings">
    <h2>Options</h2>
    <div class="set"><span>Vitesse de la voix</span>${chips('rate', RATE_CHIPS, st.rate)}</div>
    <div class="set"><span>Mots par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    ${selectionBlock(st)}
  </section>
  <section class="card info">
    <h2>Bon à savoir</h2>
    <p>La reconnaissance vocale vérifie surtout que le mot est compris. Si elle reconnaît le même son avec d'autres caractères (他 / 她), c'est accepté. Si les syllabes sont bonnes mais pas le ton, elle te le signale.</p>
    <p><b>Avant de partir en Chine :</b> les services Google n'y fonctionnent pas sans VPN. Télécharge la reconnaissance vocale <b>hors ligne</b> en chinois : appli Google › Paramètres › Voix › Reconnaissance vocale hors connexion › 中文 (普通话).</p>
  </section>`;
  bindSettings();
}

function sentenceCount() {
  const n = availableSentences().length;
  return n ? `${n} phrase${n > 1 ? 's' : ''} disponible${n > 1 ? 's' : ''}.` : 'Débloquées au fil des leçons.';
}

// ---------- Moteur d'étapes (séances, leçons, entraînement au tracé) ----------
function stepper({ back, steps, onStep, onEnd }) {
  let idx = 0, stepCleanup = null;
  app.innerHTML = `<header class="bar play-bar"><a class="back" href="${back}" aria-label="Quitter">✕</a>
    <div class="progress"><i></i></div><span class="count"></span></header><main class="stage"></main>`;
  const stage = $('.stage');
  function show() {
    $('.progress i').style.width = `${(idx / steps.length) * 100}%`;
    $('.count').textContent = `${idx + 1}/${steps.length}`;
    stage.scrollTop = 0; window.scrollTo(0, 0);
    stepCleanup = onStep(stage, steps[idx], idx, next) || null;
  }
  function next() {
    stepCleanup?.(); stepCleanup = null;
    idx++;
    if (idx >= steps.length) {
      $('.progress i').style.width = '100%'; $('.count').textContent = '';
      onEnd(stage);
    } else show();
  }
  show();
  return () => stepCleanup?.();
}

function emptyState(stage, msg, href, label) {
  stage.innerHTML = `<div class="empty-state"><div class="big-hz">学</div><p>${msg}</p><a class="btn" href="${href}">${label}</a></div>`;
}

function resultsList(results) {
  return `<ul class="res">${results.map(r => `<li class="${r.correct ? 'ok' : 'ko'}"><span class="hz">${r.w.hanzi}</span>
    <span class="mid"><span class="py">${esc(r.w.pinyin)}</span><span class="fr">${esc(r.w.fr)}</span></span>
    <span class="mark">${r.correct ? '✓' : '✗'}</span></li>`).join('')}</ul>`;
}

// ---------- Séances d'exercices ----------
const MODES = {
  cards: { skill: 'fr2zw.cards', back: '#/trad' },
  qcm: { skill: 'fr2zw.qcm', back: '#/trad/ecrit' },
  write: { skill: 'fr2zw.write', back: '#/trad/ecrit' },
  fpy: { skill: 'fr2zw.py', back: '#/trad/ecrit' },
  ccards: { skill: 'zw2fr.cards', back: '#/comp' },
  cqcm: { skill: 'zw2fr.qcm', back: '#/comp/ecrit' },
  ctype: { skill: 'zw2fr.type', back: '#/comp/ecrit' },
  tones: { skill: 'zw2fr.tone', back: '#/comp/ecrit' },
  cpy: { skill: 'zw2fr.py', back: '#/comp/ecrit' },
  ocards: { skill: 'zo2fr.cards', back: '#/comp/oral' },
  oqcm: { skill: 'zo2fr.qcm', back: '#/comp/oral' },
  ohz: { skill: 'zo2fr.hz', back: '#/comp/oral' },
  say: { skill: 'fr2zo.say', back: '#/trad/oral' },
  repeat: { skill: 'fr2zo.repeat', back: '#/trad/oral' },
};

function play(mode, query) {
  const M0 = MODES[mode]; if (!M0) return go('#/');
  const st = getSettings();
  // « ?lesson=n » : séance sur une leçon précise (depuis la page de la leçon)
  const ln = +query?.get('lesson');
  const M = ln ? { ...M0, back: `#/lesson/${ln}` } : M0;
  const items = ln ? buildSession(M.skill, st.size, 'lessons', [ln]) : buildSession(M.skill, st.size, st.pool, st.lessons);
  if (!items.length) {
    app.innerHTML = `${header('Séance', M.back)}<main class="stage"></main>`;
    if (st.pool === 'lessons' && !(st.lessons || []).length) return emptyState($('.stage'), 'Choisis au moins une leçon dans « Par leçon… ».', M.back, 'Choisir les leçons');
    const cur = currentLesson();
    if (st.pool !== 'all' && !learnedCount()) emptyState($('.stage'), "Tu n'as pas encore appris de mots. Commence par la première leçon : les exercices porteront ensuite sur ce que tu as appris.", `#/learn/${cur}`, `Apprendre la leçon ${cur}`);
    else emptyState($('.stage'), "Rien à travailler dans cette sélection pour l'instant.", M.back, 'Changer la sélection');
    return;
  }
  const results = [];
  return stepper({
    back: M.back, steps: items,
    onStep(stage, w, i, next) {
      return RENDER[mode](stage, w, (correct, extra = {}) => {
        grade(M.skill, w.id, correct); results.push({ w, correct, ...extra }); next();
      });
    },
    onEnd(stage) {
      const ok = results.filter(r => r.correct).length;
      stage.innerHTML = `<div class="summary">
        ${ring(ok / results.length, 130)}
        <h2>${ok} / ${results.length} réussis</h2>
        ${mode === 'write' ? `<p class="muted">Précision moyenne des traits : ${Math.round(100 * avg(results.map(r => r.accuracy ?? 0)))} %</p>` : ''}
        ${resultsList(results)}
        <div class="actions"><a class="btn ghost" href="${M.back}">Terminer</a><button class="btn again">Nouvelle séance</button></div>
      </div>`;
      $('.again', stage).addEventListener('click', () => render());
    },
  });
}
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;

// QCM générique (exercices et mini-test de leçon)
function qcmUI(stage, w, options, done, instr = 'Quel est le mot chinois ?') {
  const opts = shuffle([w, ...options]);
  stage.innerHTML = `
    <p class="instr">${instr}</p>
    <div class="prompt-card"><div class="fr-prompt">${esc(frAsk(w))}</div></div>
    <div class="options">${opts.map(o => `<button class="opt" data-id="${o.id}"><span class="hz">${o.hanzi}</span><span class="py">${esc(o.pinyin)}</span><span class="fr">${esc(o.fr)}</span></button>`).join('')}</div>
    <div class="actions hidden"><button class="btn next">Suivant</button></div>`;
  let timer;
  $('.options', stage).addEventListener('click', e => {
    const b = e.target.closest('.opt'); if (!b || stage.querySelector('.options.done')) return;
    const correct = +b.dataset.id === w.id;
    $('.options', stage).classList.add('done');
    $$('.opt', stage).forEach(x => { if (+x.dataset.id === w.id) x.classList.add('good'); });
    autoSay(w);
    if (!correct) b.classList.add('bad');
    if (correct) timer = setTimeout(() => done(true), 1300);
    else { $('.actions', stage).classList.remove('hidden'); $('.next', stage).addEventListener('click', () => done(false)); }
  });
  return () => clearTimeout(timer);
}

// Tracé d'un mot, caractère par caractère.
// cfg : { outline, showPinyin, showHanzi, title, hintAfter, giveUp, okLabel }
function traceUI(stage, w, cfg, done) {
  const chars = [...w.hanzi];
  const size = Math.max(210, Math.min(window.innerWidth - 40, 330, window.innerHeight - 340));
  let ci = 0, quiz = null, totalMistakes = 0, totalStrokes = 0, orderErr = 0, dirErr = 0, helps = 0, gaveUp = false, finished = false;
  stage.innerHTML = `
    ${cfg.title ? `<p class="instr step-title">${cfg.title}</p>` : ''}
    <div class="prompt-card compact"><div class="fr-prompt">${esc(frAsk(w))}</div>
      <div class="hint">${charsLabel(chars.length)}${cfg.showPinyin ? ` · <b>${esc(w.pinyin)}</b> ${sayBtn(w, 'small')}` : ''}${cfg.showHanzi ? ` · <span class="hz-inline">${w.hanzi}</span>` : ''}</div></div>
    <div class="slots">${chars.map((_, i) => `<div class="slot" data-i="${i}"></div>`).join('')}</div>
    <div class="pad" style="width:${size}px;height:${size}px"></div>
    <div class="feedback" aria-live="polite">Trace le 1er caractère${chars.length > 1 ? '' : ''}.</div>
    <div class="tools">
      <button class="tool hint-btn">Indice</button>
      <button class="tool watch-btn">Voir l'ordre</button>
      ${cfg.giveUp !== false ? '<button class="tool give-btn">Je ne sais pas</button>' : ''}
    </div>
    <div class="result hidden"></div>`;
  const pad = $('.pad', stage), fb = $('.feedback', stage);
  const markSlots = () => $$('.slot', stage).forEach((s, i) => s.classList.toggle('cur', i === ci && !finished));
  async function startChar() {
    markSlots();
    quiz = await quizChar(pad, chars[ci], {
      size, outline: cfg.outline, hintAfter: cfg.hintAfter,
      onStroke(msg, kind) { fb.textContent = msg; fb.className = 'feedback ' + kind; },
      onDone(r) {
        if (finished) return;
        totalMistakes += r.mistakes; totalStrokes += r.strokes; orderErr += r.orderErrors; dirErr += r.directionErrors;
        const slot = $(`.slot[data-i="${ci}"]`, stage);
        if (slot) { slot.classList.add('filled'); staticChar(slot, chars[ci], 52); }
        ci++;
        if (ci < chars.length) {
          fb.textContent = `Bien ! Caractère ${ci + 1}/${chars.length}.`; fb.className = 'feedback ok';
          setTimeout(() => { if (!finished) startChar(); }, 650);
        } else finish();
      },
    });
  }
  function finish() {
    finished = true; markSlots();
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
    res.innerHTML = `<div class="verdict-line ${correct ? 'ok' : 'ko'}">${correct ? (cfg.okLabel || '✓ Bien écrit !') : '✗ À retravailler'}</div>
      <div class="answer"><span class="hz">${w.hanzi}</span><span class="py">${esc(w.pinyin)}</span>${sayBtn(w, 'small')}</div>
      <div class="muted">${details}</div>
      <button class="btn next">Suivant</button>`;
    res.classList.remove('hidden');
    autoSay(w);
    $('.next', res).addEventListener('click', () => done(correct, { accuracy: gaveUp ? 0 : accuracy }));
  }
  $('.hint-btn', stage).addEventListener('click', () => { if (!quiz) return; helps++; quiz.hint(); fb.textContent = `Trait ${quiz.current + 1} mis en évidence (compte comme une aide).`; fb.className = 'feedback'; });
  $('.watch-btn', stage).addEventListener('click', async () => { if (!quiz) return; helps += 2; fb.textContent = "Regarde bien l'ordre des traits… puis reprends."; fb.className = 'feedback'; await quiz.animate(); });
  $('.give-btn', stage)?.addEventListener('click', () => {
    if (finished) return; gaveUp = true;
    chars.forEach((c, i) => { const s = $(`.slot[data-i="${i}"]`, stage); if (!s.classList.contains('filled')) { s.classList.add('filled', 'revealed'); staticChar(s, c, 52); } });
    if (quiz) { quiz.destroy(); animateChar(pad, chars[Math.min(ci, chars.length - 1)], size); }
    finish();
  });
  startChar();
  return () => { finished = true; quiz?.destroy(); };
}

const RENDER = {
  cards(stage, w, done) {
    stage.innerHTML = `
      <p class="instr">Imagine le mot en chinois, puis retourne la carte.</p>
      <div class="flip" role="button" tabindex="0" aria-label="Retourner la carte"><div class="card3d">
        <div class="face f-front"><div class="fr-prompt">${esc(frAsk(w))}</div><div class="hint">${charsLabel(nChars(w))} · touche pour retourner</div></div>
        <div class="face f-back"><div class="hz-big">${w.hanzi}</div><div class="py">${esc(w.pinyin)} ${sayBtn(w, 'small')}</div><div class="fr small">${esc(w.fr)}</div></div>
      </div></div>
      <div class="actions verdict hidden"><button class="btn ko">J'avais faux</button><button class="btn ok">J'avais juste</button></div>`;
    let turning = false, spoken = false;
    $('.flip', stage).addEventListener('click', () => {
      if (turning) return; turning = true;
      const c = $('.card3d', stage), v = $('.verdict', stage);
      if (!c) return;
      c.classList.add('turning');
      setTimeout(() => {
        c.classList.toggle('flipped'); c.classList.remove('turning'); turning = false;
        v?.classList.remove('hidden');
        if (!spoken && c.classList.contains('flipped')) { spoken = true; autoSay(w); }
      }, 170);
    });
    $('.ok', stage).addEventListener('click', () => done(true));
    $('.ko', stage).addEventListener('click', () => done(false));
  },
  qcm(stage, w, done) { return qcmUI(stage, w, distractors(w), done); },
  write(stage, w, done) {
    const st = getSettings();
    return traceUI(stage, w, { outline: st.outline, showPinyin: st.pinyin }, done);
  },

  // ----- Compréhension : chinois écrit -> français -----
  ccards(stage, w, done) {
    stage.innerHTML = `
      <p class="instr">Quel est le sens ? Et le pinyin ? Puis retourne la carte.</p>
      <div class="flip" role="button" tabindex="0" aria-label="Retourner la carte"><div class="card3d">
        <div class="face f-front"><div class="hz-big">${w.hanzi}</div><div class="hint">touche pour retourner</div></div>
        <div class="face f-back"><div class="hz-mid">${w.hanzi}</div><div class="py">${esc(w.pinyin)} ${sayBtn(w, 'small')}</div><div class="fr-prompt sm">${esc(w.fr)}</div></div>
      </div></div>
      <div class="actions verdict hidden"><button class="btn ko">J'avais faux</button><button class="btn ok">J'avais juste</button></div>`;
    let turning = false, spoken = false;
    $('.flip', stage).addEventListener('click', () => {
      if (turning) return; turning = true;
      const c = $('.card3d', stage), v = $('.verdict', stage);
      c.classList.add('turning');
      setTimeout(() => {
        c.classList.toggle('flipped'); c.classList.remove('turning'); turning = false;
        v?.classList.remove('hidden');
        if (!spoken && c.classList.contains('flipped')) { spoken = true; autoSay(w); }
      }, 170);
    });
    $('.ok', stage).addEventListener('click', () => done(true));
    $('.ko', stage).addEventListener('click', () => done(false));
  },

  cqcm(stage, w, done) {
    const st = getSettings();
    const opts = shuffle([w, ...distractors(w)]);
    stage.innerHTML = `
      <p class="instr">Que veut dire ce mot ?</p>
      <div class="prompt-card"><div class="hz-big">${w.hanzi}</div>${st.cpinyin ? `<div class="py center">${esc(w.pinyin)}</div>` : ''}</div>
      <div class="options list">${opts.map(o => `<button class="opt fr-opt" data-id="${o.id}"><span class="fr-txt">${esc(frClean(o.fr))}</span><span class="py">${o.hanzi} · ${esc(o.pinyin)}</span></button>`).join('')}</div>
      <div class="actions hidden"><button class="btn next">Suivant</button></div>`;
    let timer;
    $('.options', stage).addEventListener('click', e => {
      const b = e.target.closest('.opt'); if (!b || stage.querySelector('.options.done')) return;
      const correct = +b.dataset.id === w.id;
      $('.options', stage).classList.add('done');
      $$('.opt', stage).forEach(x => { if (+x.dataset.id === w.id) x.classList.add('good'); });
      if (!correct) b.classList.add('bad');
      autoSay(w);
      if (correct) timer = setTimeout(() => done(true), 1300);
      else { $('.actions', stage).classList.remove('hidden'); $('.next', stage).addEventListener('click', () => done(false)); }
    });
    return () => clearTimeout(timer);
  },

  ctype(stage, w, done) {
    const st = getSettings();
    stage.innerHTML = `
      <p class="instr">Que veut dire ce mot ? Réponds <b>en français</b>.</p>
      <div class="prompt-card"><div class="hz-big">${w.hanzi}</div>${st.cpinyin ? `<div class="py center">${esc(w.pinyin)}</div>` : ''}</div>
      <form class="type-form" autocomplete="off">
        <input class="type-in" type="text" placeholder="Le sens en français (ex. aller)" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
        <div class="type-note hidden"></div>
        <div class="actions"><button type="button" class="btn ghost idk">Je ne sais pas</button><button type="submit" class="btn">Valider</button></div>
      </form>
      <div class="result hidden"></div>`;
    const input = $('.type-in', stage);
    setTimeout(() => input.focus(), 50);
    function finish(given) {
      const ok = given !== null && matchFr(given, frClean(w.fr));
      $('.type-form', stage).classList.add('hidden');
      const res = $('.result', stage);
      res.innerHTML = `<div class="verdict-line ${ok ? 'ok' : 'ko'}">${ok ? '✓ Correct !' : given === null ? 'Réponse' : '✗ Pas tout à fait'}</div>
        ${given ? `<div class="muted">Ta réponse : « ${esc(given)} »</div>` : ''}
        <div class="answer"><span class="py">${esc(w.pinyin)}</span>${sayBtn(w, 'small')}</div>
        <div class="fr-prompt sm">${esc(w.fr)}</div>
        <div class="actions">${!ok && given ? '<button class="btn ghost accept">J\'avais juste</button>' : ''}<button class="btn next">Suivant</button></div>`;
      res.classList.remove('hidden');
      autoSay(w);
      $('.next', res).addEventListener('click', () => done(ok));
      $('.accept', res)?.addEventListener('click', () => done(true));
    }
    $('.type-form', stage).addEventListener('submit', e => {
      e.preventDefault(); const v = input.value.trim(); if (!v) return;
      // Le pinyin (ou les caractères) au lieu du sens : on le signale sans compter d'erreur.
      const chars = w.syl.map((_, i) => [...w.hanzi][i] || '');
      const pm = !hasHan(v) && matchPinyin(v, w.syl, chars);
      if (hasHan(v) || (pm && pm.letters && !matchFr(v, frClean(w.fr)))) {
        const note = $('.type-note', stage);
        note.innerHTML = hasHan(v) ? 'Ici, on attend le <b>sens en français</b>, pas les caractères.'
          : `${pm.ok ? '✓ Bon pinyin' : 'C\'est du pinyin'} (${esc(numberedToMarks(v))}) ! Mais ici, écris le <b>sens en français</b>.`;
        note.classList.remove('hidden'); input.value = ''; input.focus();
        return;
      }
      input.blur(); finish(v);
    });
    $('.idk', stage).addEventListener('click', () => finish(null));
  },

  tones(stage, w, done) {
    const syl = w.syl, picks = syl.map(() => 0);
    const names = { 1: '1er', 2: '2e', 3: '3e', 4: '4e', 5: 'neutre' };
    stage.innerHTML = `
      <p class="instr">Choisis le ton de chaque syllabe.</p>
      <div class="prompt-card compact"><div class="hz-big">${w.hanzi}</div><div class="hint">${esc(frClean(w.fr))}</div></div>
      <div class="tone-grid">${syl.map((s, i) => { const b = toneless(s); return `
        <div class="syl-col" data-i="${i}"><div class="syl-hz">${[...w.hanzi][i] && syl.length === [...w.hanzi].length ? [...w.hanzi][i] : ''}</div>
          ${[1, 2, 3, 4, 5].map(t => `<button class="tone-btn" data-t="${t}"><b>${withTone(b, t)}</b><small>${names[t]}</small></button>`).join('')}
        </div>`; }).join('')}</div>
      <div class="actions"><button class="btn check" disabled>Valider</button></div>
      <div class="result hidden"></div>`;
    $('.tone-grid', stage).addEventListener('click', e => {
      const b = e.target.closest('.tone-btn'); if (!b || stage.querySelector('.tone-grid.done')) return;
      const col = b.closest('.syl-col'), i = +col.dataset.i;
      picks[i] = +b.dataset.t;
      $$('.tone-btn', col).forEach(x => x.classList.toggle('sel', x === b));
      $('.check', stage).disabled = picks.some(p => !p);
    });
    $('.check', stage).addEventListener('click', () => {
      const grid = $('.tone-grid', stage); grid.classList.add('done');
      let ok = true;
      syl.forEach((s, i) => {
        const t = toneOf(s), col = $(`.syl-col[data-i="${i}"]`, stage);
        $(`.tone-btn[data-t="${t}"]`, col).classList.add('good');
        if (picks[i] !== t) { ok = false; $(`.tone-btn[data-t="${picks[i]}"]`, col).classList.add('bad'); }
      });
      $('.check', stage).closest('.actions').classList.add('hidden');
      const res = $('.result', stage);
      res.innerHTML = `<div class="verdict-line ${ok ? 'ok' : 'ko'}">${ok ? '✓ Tous les tons sont justes !' : '✗ Pas tout à fait'}</div>
        <div class="answer"><span class="py big">${esc(w.pinyin)}</span>${sayBtn(w, 'small')}</div>
        <button class="btn next">Suivant</button>`;
      res.classList.remove('hidden');
      say(w.hanzi);
      $('.next', res).addEventListener('click', () => done(ok));
    });
  },

  cpy(stage, w, done) { return pinyinTypeUI(stage, w, done, false); },
  fpy(stage, w, done) { return pinyinTypeUI(stage, w, done, true); },

  // ----- Compréhension orale : chinois oral -> français -----
  ocards(stage, w, done) {
    stage.innerHTML = `
      <p class="instr">Écoute. Que veut dire ce mot ? Puis retourne la carte.</p>
      <div class="flip" role="button" tabindex="0" aria-label="Retourner la carte"><div class="card3d">
        <div class="face f-front">${playBtn(w)}<div class="hint">touche la carte pour retourner</div></div>
        <div class="face f-back"><div class="hz-mid">${w.hanzi}</div><div class="py">${esc(w.pinyin)} ${sayBtn(w, 'small')}</div><div class="fr-prompt sm">${esc(w.fr)}</div></div>
      </div></div>
      <div class="actions verdict hidden"><button class="btn ko">J'avais faux</button><button class="btn ok">J'avais juste</button></div>`;
    say(w.hanzi);
    let turning = false;
    $('.flip', stage).addEventListener('click', e => {
      if (e.target.closest('.play-big') || turning) return; turning = true;
      const c = $('.card3d', stage), v = $('.verdict', stage);
      c.classList.add('turning');
      setTimeout(() => { c.classList.toggle('flipped'); c.classList.remove('turning'); turning = false; v?.classList.remove('hidden'); }, 170);
    });
    $('.ok', stage).addEventListener('click', () => done(true));
    $('.ko', stage).addEventListener('click', () => done(false));
  },

  oqcm(stage, w, done) {
    const opts = shuffle([w, ...distractors(w)]);
    stage.innerHTML = `
      <p class="instr">Écoute : que veut dire ce mot ?</p>
      <div class="prompt-card listen">${playBtn(w)}<div class="reveal hidden"><span class="hz-mid">${w.hanzi}</span> <span class="py">${esc(w.pinyin)}</span></div></div>
      <div class="options list">${opts.map(o => `<button class="opt fr-opt" data-id="${o.id}"><span class="fr-txt">${esc(frClean(o.fr))}</span><span class="py">${o.hanzi} · ${esc(o.pinyin)}</span></button>`).join('')}</div>
      <div class="actions hidden"><button class="btn next">Suivant</button></div>`;
    say(w.hanzi);
    return choiceLogic(stage, w, done);
  },

  ohz(stage, w, done) {
    // pas d'homophones parmi les propositions : à l'oral ils seraient indiscernables
    const same = o => toneless(o.pinyin) === toneless(w.pinyin);
    let others = distractors(w, 8).filter(o => !same(o)).slice(0, 3);
    const opts = shuffle([w, ...others]);
    stage.innerHTML = `
      <p class="instr">Écoute : quel est ce mot ?</p>
      <div class="prompt-card listen">${playBtn(w)}</div>
      <div class="options">${opts.map(o => `<button class="opt" data-id="${o.id}"><span class="hz">${o.hanzi}</span><span class="py">${esc(o.pinyin)}</span><span class="fr">${esc(frClean(o.fr))}</span></button>`).join('')}</div>
      <div class="actions hidden"><button class="btn next">Suivant</button></div>`;
    say(w.hanzi);
    return choiceLogic(stage, w, done);
  },

  // ----- Parler : français -> chinois oral -----
  say(stage, w, done) { return speakUI(stage, w, 'say', done); },
  repeat(stage, w, done) { return speakUI(stage, w, 'repeat', done); },
};

// Saisie libre du pinyin (tons par chiffres « ni3 hao3 » ou par accents).
// fromFr = false : on voit le caractère ; true : on voit le français (tous les synonymes sont acceptés).
function pinyinTypeUI(stage, w, done, fromFr) {
  // sens d'un mot : « voir ; apercevoir » -> {voir, apercevoir} ; un synonyme partage le sens demandé
  const senses = x => frClean(x.fr).toLowerCase().split(';').map(t => t.trim()).filter(Boolean);
  const asked = frClean(w.fr).toLowerCase().trim(), main = senses(w);
  const accepted = fromFr ? [w, ...WORDS.filter(x => x !== w && !/suffixe/.test(x.fr) && (frClean(x.fr).toLowerCase().trim() === asked || (main.length === 1 && senses(x).includes(main[0]))))] : [w];
  const charsOf = x => x.syl.map((_, i) => [...x.hanzi][i] || '');
  stage.innerHTML = `
    <p class="instr">${fromFr ? 'Écris ce mot en pinyin, tons compris.' : 'Tape le pinyin, tons compris.'}</p>
    <div class="prompt-card">${fromFr
      ? `<div class="fr-prompt">${esc(frClean(w.fr))}</div><div class="hint">${charsLabel(nChars(w))}${accepted.length > 1 ? ' · plusieurs réponses possibles' : ''}</div>`
      : `<div class="hz-big">${w.hanzi}</div><div class="hint">${esc(frClean(w.fr))}</div>`}</div>
    <form class="type-form" autocomplete="off">
      <input class="type-in" type="text" placeholder="ex. ni3 hao3" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">
      <div class="py-preview"></div>
      <div class="actions"><button type="button" class="btn ghost idk">Je ne sais pas</button><button type="submit" class="btn">Valider</button></div>
    </form>
    <div class="hint small py-tip">Ton = chiffre après la syllabe (bu4 → bù) · ton neutre : 5 ou rien · ü = v</div>
    <div class="result hidden"></div>`;
  const input = $('.type-in', stage), prev = $('.py-preview', stage);
  input.addEventListener('input', () => { prev.textContent = numberedToMarks(input.value); });
  setTimeout(() => input.focus(), 50);
  function finish(given) {
    // meilleur appariement parmi les réponses acceptées : tout juste > bonnes syllabes > rien
    let best = { x: w, m: { letters: false, tones: [], ok: false } };
    if (given) for (const x of accepted) {
      const m = matchPinyin(given, x.syl, charsOf(x));
      if (m.letters && m.ok) { best = { x, m }; break; }
      if (m.letters && !best.m.letters) best = { x, m };
    }
    const { x, m } = best, ok = m.letters && m.ok;
    $('.type-form', stage).classList.add('hidden');
    $('.py-tip', stage).classList.add('hidden');
    const res = $('.result', stage);
    const syls = x.syl.map((sy, i) => `<span class="syl ${m.letters ? (m.tones[i] ? 'good' : 'bad') : ''}">${esc(sy)}</span>`).join(' ');
    res.innerHTML = `<div class="verdict-line ${ok ? 'ok' : 'ko'}">${ok ? '✓ Exact !' : m.letters ? '≈ Bonnes syllabes, tons à revoir' : given === null ? 'Réponse' : '✗ Ce n\'est pas ça'}</div>
      ${given ? `<div class="muted">Ta réponse : « ${esc(numberedToMarks(given))} »</div>` : ''}
      <div class="answer">${fromFr ? `<span class="hz">${x.hanzi}</span>` : ''}<span class="py big">${syls}</span>${sayBtn(x, 'small')}</div>
      ${fromFr && accepted.length > 1 ? `<div class="muted small">Aussi accepté : ${accepted.filter(a => a !== x).map(a => `${a.hanzi} ${esc(a.pinyin)}`).join(' · ')}</div>` : ''}
      <div class="actions"><button class="btn next">Suivant</button></div>`;
    res.classList.remove('hidden');
    autoSay(x);
    $('.next', res).addEventListener('click', () => done(ok));
  }
  $('.type-form', stage).addEventListener('submit', e => { e.preventDefault(); const v = input.value.trim(); if (v) { input.blur(); finish(v); } });
  $('.idk', stage).addEventListener('click', () => finish(null));
}

function playBtn(w) {
  return `<button class="play-big say" data-say="${esc(w.hanzi)}" aria-label="Écouter"><span>🔊</span><small>Réécouter</small></button>`;
}

// Logique commune des QCM « à l'écoute »
function choiceLogic(stage, w, done) {
  let timer;
  $('.options', stage).addEventListener('click', e => {
    const b = e.target.closest('.opt'); if (!b || stage.querySelector('.options.done')) return;
    const correct = +b.dataset.id === w.id;
    $('.options', stage).classList.add('done');
    $('.reveal', stage)?.classList.remove('hidden');
    $$('.opt', stage).forEach(x => { if (+x.dataset.id === w.id) x.classList.add('good'); });
    if (!correct) b.classList.add('bad');
    if (correct) timer = setTimeout(() => done(true), 1300);
    else { $('.actions', stage).classList.remove('hidden'); $('.next', stage).addEventListener('click', () => done(false)); }
  });
  return () => clearTimeout(timer);
}

// Exercice au micro. mode 'say' : on voit le français ; mode 'repeat' : on voit et entend le mot.
function speakUI(stage, w, mode, done) {
  const st = getSettings();
  let listening = false, closed = false, tries = 0;
  stage.innerHTML = mode === 'say' ? `
      <p class="instr">Dis ce mot en chinois.</p>
      <div class="prompt-card"><div class="fr-prompt">${esc(frAsk(w))}</div><div class="hint">${charsLabel(nChars(w))}${st.pinyin ? ` · <b>${esc(w.pinyin)}</b>` : ''}</div></div>`
    : `
      <p class="instr">Écoute, puis répète.</p>
      <div class="prompt-card"><div class="hz-big">${w.hanzi}</div><div class="py center big">${esc(w.pinyin)} ${sayBtn(w)}</div><div class="hint">${esc(frClean(w.fr))}</div></div>`;
  stage.innerHTML += `
      <button class="mic" aria-label="Parler"><span class="mic-ico">🎤</span></button>
      <div class="mic-status">Touche le micro puis parle</div>
      ${nChars(w) === 1 ? `<div class="hint small">Astuce : un seul caractère est mal reconnu. Dis-le deux fois (« ${w.hanzi}${w.hanzi} ») ou dans une petite phrase.</div>` : ''}
      <div class="result hidden"></div>`;
  if (mode === 'repeat') say(w.hanzi);
  const mic = $('.mic', stage), status = $('.mic-status', stage), res = $('.result', stage);
  mic.addEventListener('click', async () => {
    if (listening) { stopListening(); return; }
    listening = true; mic.classList.add('on'); status.textContent = "J'écoute… parle maintenant"; res.classList.add('hidden');
    let r;
    try { r = compareSpeech(w, await listen()); }
    catch (e) { r = { level: 'error', msg: sttMessage(e) }; }
    listening = false; if (closed) return;
    mic.classList.remove('on');
    if (r.level === 'none' || r.level === 'error') { status.textContent = r.msg || "Je n'ai rien entendu. Touche le micro et réessaie."; return; }
    tries++;
    status.textContent = '';
    show(r);
  });
  function show(r) {
    const ok = r.level === 'exact' || r.level === 'homophone';
    const verdict = {
      exact: '✓ Parfait !',
      homophone: '✓ Bien prononcé',
      tones: '≈ Syllabes justes, ton à revoir',
      miss: '✗ Ce n\'est pas ce mot',
    }[r.level];
    const via = r.via ? ` (repéré dans « ${esc(r.full)} »)` : '';
    const note = {
      exact: via ? `Reconnu${via}.` : '',
      homophone: `Compris comme « ${r.heard} »${via} : même prononciation.`,
      tones: `Compris comme « ${r.heard} » (${esc(r.heardPinyin)}). Écoute bien le ton attendu.`,
      miss: `Compris : « ${esc(r.heard)} » (${esc(r.heardPinyin)}).`,
    }[r.level];
    res.innerHTML = `<div class="verdict-line ${ok ? 'ok' : 'ko'}">${verdict}</div>
      ${note ? `<div class="muted">${note}</div>` : ''}
      <div class="answer"><span class="hz">${w.hanzi}</span><span class="py">${esc(w.pinyin)}</span>${sayBtn(w, 'small')}</div>
      <div class="actions">${ok ? '' : '<button class="btn ghost retry">Réessayer</button>'}${!ok ? '<button class="btn ghost accept">J\'avais juste</button>' : ''}<button class="btn next">Suivant</button></div>`;
    res.classList.remove('hidden');
    if (!ok) say(w.hanzi);
    $('.next', res).addEventListener('click', () => done(ok && tries === 1));
    $('.accept', res)?.addEventListener('click', () => done(true));
    $('.retry', res)?.addEventListener('click', () => { res.classList.add('hidden'); status.textContent = 'Touche le micro puis parle'; });
  }
  return () => { closed = true; if (listening) stopListening(); };
}

// ---------- Apprendre une leçon ----------
// Pour chaque mot : 1. découverte (animation + son)  2. tracé avec modèle  3. tracé de mémoire.
// Puis mini-test (QCM sur les mots de la leçon). Les mots deviennent « appris ».
function discoverUI(stage, w, i, total, done) {
  const size = Math.min(140, Math.floor((window.innerWidth - 60) / Math.min(nChars(w), 3)));
  stage.innerHTML = `
    <p class="instr step-title">Nouveau mot ${i}/${total}</p>
    <div class="learn-card">
      ${animBoxes(w, size)}
      <button class="ghost replay">Rejouer l'ordre des traits</button>
      <div class="py big">${esc(w.pinyin)} ${sayBtn(w)}</div>
      <div class="fr big">${esc(w.fr)}</div>
      <div class="muted">${w.strokes} traits${nChars(w) > 1 ? ` · ${[...w.hanzi].map(c => c + (BY_RANK.some(x => x.hanzi === c && x.rank < w.rank) ? ' (déjà vu)' : '')).join(' + ')}` : ''}</div>
    </div>
    <div class="actions"><button class="btn next">Je le trace ›</button></div>`;
  const replay = () => playAnim(stage, w, size);
  replay(); autoSay(w);
  $('.replay', stage).addEventListener('click', replay);
  $('.next', stage).addEventListener('click', () => done());
}

function learn(n) {
  n = +n; if (!(n >= 1 && n <= LESSON_COUNT)) return go('#/list');
  const ws = lessonWords(n);
  const steps = [];
  ws.forEach((w, i) => {
    steps.push({ kind: 'discover', w, i: i + 1 });
    steps.push({ kind: 'guided', w });
    steps.push({ kind: 'memory', w });
  });
  shuffle(ws).forEach(w => steps.push({ kind: 'test', w }));
  const results = [];
  return stepper({
    back: `#/lesson/${n}`, steps,
    onStep(stage, s, idx, next) {
      if (s.kind === 'discover') return discoverUI(stage, s.w, s.i, ws.length, next);
      if (s.kind === 'guided') return traceUI(stage, s.w, {
        title: 'Trace en suivant le modèle', outline: true, showPinyin: true, hintAfter: 1, giveUp: false, okLabel: '✓ Bien tracé !',
      }, () => next());
      if (s.kind === 'memory') return traceUI(stage, s.w, {
        title: 'Maintenant de mémoire', outline: false, showPinyin: true, hintAfter: 2, okLabel: '✓ Bravo, de mémoire !',
      }, (correct) => { grade('fr2zw.write', s.w.id, correct); markLearned(s.w.id); next(); });
      if (s.kind === 'test') {
        const others = shuffle(ws.filter(x => x.id !== s.w.id)).slice(0, 3);
        const fill = others.length < 3 ? distractors(s.w, 3 - others.length) : [];
        return qcmUI(stage, s.w, [...others, ...fill], correct => {
          grade('fr2zw.qcm', s.w.id, correct); results.push({ w: s.w, correct }); next();
        }, 'Mini-test : quel est le mot chinois ?');
      }
    },
    onEnd(stage) {
      const ok = results.filter(r => r.correct).length;
      const nextN = Math.min(n + 1, LESSON_COUNT);
      stage.innerHTML = `<div class="summary">
        <div class="big-hz">好</div>
        <h2>Leçon ${n} terminée</h2>
        <p class="muted">Mini-test : ${ok}/${results.length}. Ces mots font maintenant partie de tes exercices de traduction.</p>
        ${resultsList(results)}
        <div class="actions"><a class="btn ghost" href="#/trad">S'exercer</a>${n < LESSON_COUNT ? `<a class="btn" href="#/learn/${nextN}">Leçon ${nextN} ›</a>` : ''}</div>
      </div>`;
    },
  });
}

// ---------- Entraînement au tracé d'un mot (depuis sa fiche) ----------
function traceWord(id) {
  const w = WORDS[+id]; if (!w) return go('#/list');
  const steps = [{ kind: 'guided' }, { kind: 'guided2' }, { kind: 'memory' }];
  let last = null;
  return stepper({
    back: `#/word/${w.id}`, steps,
    onStep(stage, s, i, next) {
      if (s.kind === 'memory') return traceUI(stage, w, { title: 'De mémoire', outline: false, showPinyin: true, hintAfter: 2 },
        (correct) => { last = correct; grade('fr2zw.write', w.id, correct); markLearned(w.id); next(); });
      return traceUI(stage, w, { title: i ? 'Encore une fois avec le modèle' : 'Avec le modèle', outline: true, showPinyin: true, hintAfter: 1, giveUp: false, okLabel: '✓ Bien tracé !' }, () => next());
    },
    onEnd(stage) {
      stage.innerHTML = `<div class="summary"><div class="big-hz">${w.hanzi}</div>
        <h2>${last ? 'Bien mémorisé !' : 'Continue, ça vient !'}</h2>
        <div class="actions"><a class="btn ghost" href="#/word/${w.id}">Retour à la fiche</a><button class="btn again">Recommencer</button></div></div>`;
      $('.again', stage).addEventListener('click', () => render());
    },
  });
}

// ---------- Révisions du jour ----------
const SKILL_MODE = Object.fromEntries(Object.entries(MODES).map(([m, x]) => [x.skill, m]));
function review() {
  const { total, items } = dueReview(60);
  if (!items.length) {
    app.innerHTML = `${header('Révisions du jour')}<main class="stage"></main>`;
    const nd = nextDue();
    return emptyState($('.stage'), nd ? `Rien à réviser pour l'instant. Prochaine révision dans ${fmtDelay(nd)}.` : 'Rien à réviser : fais d\'abord quelques exercices.', '#/', 'Retour à l\'accueil');
  }
  const results = [];
  return stepper({
    back: '#/', steps: items,
    onStep(stage, it, i, next) {
      const c = RENDER[SKILL_MODE[it.skill]](stage, it.word, (correct, extra = {}) => {
        grade(it.skill, it.word.id, correct); results.push({ w: it.word, correct, ...extra }); next();
      });
      stage.insertAdjacentHTML('afterbegin', `<div class="review-tag">${GROUPS[SKILLS[it.skill].group]} · ${SKILLS[it.skill].label}</div>`);
      return c;
    },
    onEnd(stage) {
      const ok = results.filter(r => r.correct).length, left = dueReview(0).total;
      stage.innerHTML = `<div class="summary">
        ${ring(ok / results.length, 130)}
        <h2>${ok} / ${results.length} réussis</h2>
        <p class="muted">${total > items.length ? `Il restait ${total - items.length} révisions au-delà de cette série.` : ''} ${left ? `${left} révision(s) encore à faire maintenant.` : 'Révisions du jour terminées !'}</p>
        ${resultsList(results)}
        <div class="actions"><a class="btn ghost" href="#/">Accueil</a>${left ? '<button class="btn again">Continuer</button>' : ''}</div>
      </div>`;
      $('.again', stage)?.addEventListener('click', () => render());
    },
  });
}

// ---------- Questions / réponses (dialogues) ----------
const QA_BRANCH = {
  cards: { skill: 'qa.cards', title: 'Découvrir les dialogues' },
  ww: { skill: 'qa.ww', q: 'read', a: 'write', title: 'Lire → écrire' },
  ws: { skill: 'qa.ws', q: 'read', a: 'speak', title: 'Lire → dire' },
  ow: { skill: 'qa.ow', q: 'listen', a: 'write', title: 'Écouter → écrire' },
  os: { skill: 'qa.os', q: 'listen', a: 'speak', title: 'Écouter → dire' },
};
const aiLabel = ai => `${PROVIDERS[ai.provider]?.label || ''} · ${ai.model || PROVIDERS[ai.provider]?.model || ''}`;

function qa() {
  const st = getSettings();
  if (!qaUnlocked()) {
    const cur = currentLesson();
    app.innerHTML = `${header('Questions')}
    <section class="card locked">
      <div class="big-hz">问</div>
      <h2>Bientôt débloqué</h2>
      <p>Les dialogues s'ouvrent quand les leçons 1 à ${QA_UNLOCK_LESSON} sont terminées : tu auras alors assez de mots pour tes premières questions et réponses (他在不在？ 你去不去？…).</p>
      <div class="lesson-dots">${Array.from({ length: QA_UNLOCK_LESSON }, (_, i) => `<span class="${lessonState(i + 1).done ? 'on' : ''}">${i + 1}</span>`).join('')}</div>
      <a class="btn" href="#/learn/${cur}">Continuer : leçon ${cur}</a>
    </section>`;
    return;
  }
  const avail = availableDialogues().length;
  const ai = st.ai || {};
  app.innerHTML = `${header('Questions')}
  <p class="lead">Des mini-dialogues de voyage construits uniquement avec tes mots appris : <b>${avail}</b> disponibles sur ${DIALOGUES.length}. Chaque leçon en débloque de nouveaux.</p>
  <a class="bubble wide" href="#/qa/play/cards"><span class="ico">对</span>
    <span><span class="t">Découvrir les dialogues</span><span class="d">Lis et écoute une question et ses réponses possibles.</span></span></a>
  <div class="qa-grid">
    <a class="bubble" href="#/qa/play/ww"><span class="ico">读</span><span class="t">Lire → écrire</span><span class="d">Question écrite, réponse tapée</span></a>
    <a class="bubble" href="#/qa/play/ws"><span class="ico">说</span><span class="t">Lire → dire</span><span class="d">Question écrite, réponse au micro</span></a>
    <a class="bubble" href="#/qa/play/ow"><span class="ico">听</span><span class="t">Écouter → écrire</span><span class="d">Question entendue, réponse tapée</span></a>
    <a class="bubble accent" href="#/qa/play/os"><span class="ico">聊</span><span class="t">Écouter → dire</span><span class="d">Une vraie conversation</span></a>
  </div>
  <section class="card settings">
    <h2>Séance</h2>
    <div class="set"><span>Correction</span><a class="ai-status ${aiConfigured(ai) ? 'on' : ''}" href="#/settings">${aiConfigured(ai) ? `IA activée · ${esc(aiLabel(ai))}` : 'Comparaison simple aux exemples · activer l\'IA ›'}</a></div>
    <div class="set"><span>Questions par séance</span>${chips('size', [[10, '10'], [20, '20'], [40, '40']], st.size)}</div>
    ${selectionBlock(st, 'qaPool', QA_POOL_CHIPS)}
  </section>
  ${PINYIN_TIP}`;
  bindSettings();
}

function qaPlay(branch) {
  const B = QA_BRANCH[branch]; if (!B || !qaUnlocked()) return go('#/qa');
  const st = getSettings();
  const items = buildDialogueSession(B.skill, st.size, st.qaPool || 'learned', st.lessons);
  if (!items.length) {
    app.innerHTML = `${header(B.title, '#/qa')}<main class="stage"></main>`;
    return emptyState($('.stage'), 'Aucun dialogue dans cette sélection pour l\'instant.', '#/qa', 'Changer la sélection');
  }
  const results = [];
  return stepper({
    back: '#/qa', steps: items,
    onStep(stage, d, i, next) {
      const ui = branch === 'cards' ? qaCardUI : qaUI;
      return ui(stage, d, B, correct => { grade(B.skill, d.id, correct); results.push({ d, correct }); next(); });
    },
    onEnd(stage) {
      const ok = results.filter(r => r.correct).length;
      stage.innerHTML = `<div class="summary">
        ${ring(ok / results.length, 130)}
        <h2>${ok} / ${results.length} réussis</h2>
        <ul class="res">${results.map(r => `<li class="${r.correct ? 'ok' : 'ko'}"><span class="mid"><span class="qa-zh sm">${r.d.q.zh}</span><span class="fr">${esc(r.d.q.fr)}</span></span><span class="mark">${r.correct ? '✓' : '✗'}</span></li>`).join('')}</ul>
        <div class="actions"><a class="btn ghost" href="#/qa">Terminer</a><button class="btn again">Nouvelle séance</button></div>
      </div>`;
      $('.again', stage).addEventListener('click', () => render());
    },
  });
}

function answersBlock(d, highlight) {
  return `<div class="qa-answers">${d.a.map(a => `<div class="qa-a ${a === highlight ? 'hit' : ''}">
    <div class="qa-zh sm">${a.zh} ${sayText(a.zh, 'small')}</div><div class="py">${esc(a.py)}</div><div class="fr">${esc(a.fr)}</div></div>`).join('')}</div>`;
}

// Découverte : question, puis réponses possibles, auto-évaluation
function qaCardUI(stage, d, B, done) {
  stage.innerHTML = `
    <p class="instr">Lis et écoute. Comprends-tu la question ?</p>
    <div class="prompt-card qa-q"><div class="qa-zh">${d.q.zh} ${sayText(d.q.zh)}</div><div class="py">${esc(d.q.py)}</div>
      <div class="fr-q hidden">${esc(d.q.fr)}</div></div>
    <div class="actions show-row"><button class="btn ghost show">Voir la traduction et les réponses</button></div>
    <div class="more hidden">${answersBlock(d)}
      <div class="actions"><button class="btn ko">Pas compris</button><button class="btn ok">Compris</button></div></div>`;
  say(d.q.zh);
  $('.show', stage).addEventListener('click', () => {
    $('.fr-q', stage).classList.remove('hidden'); $('.more', stage).classList.remove('hidden'); $('.show-row', stage).classList.add('hidden');
  });
  $('.ok', stage).addEventListener('click', () => done(true));
  $('.ko', stage).addEventListener('click', () => done(false));
}

// Question écrite ou orale -> réponse tapée ou dite, corrigée par l'IA (ou hors ligne)
function qaUI(stage, d, B, done) {
  const qBlock = B.q === 'read'
    ? `<div class="prompt-card qa-q"><div class="qa-zh">${d.q.zh}</div>
        <div class="py q-py hidden">${esc(d.q.py)} ${sayText(d.q.zh, 'small')}</div><div class="fr-q hidden">${esc(d.q.fr)}</div>
        <div class="helps"><button class="help h-py">Pinyin</button><button class="help h-fr">Traduction</button></div></div>`
    : `<div class="prompt-card qa-q listen"><button class="play-big say" data-say="${esc(d.q.zh)}" aria-label="Écouter"><span>🔊</span><small>Réécouter</small></button>
        <div class="qa-zh q-zh hidden">${d.q.zh}</div><div class="py q-py hidden">${esc(d.q.py)}</div><div class="fr-q hidden">${esc(d.q.fr)}</div>
        <div class="helps"><button class="help h-txt">Voir le texte</button><button class="help h-fr">Traduction</button></div></div>`;
  return respondUI(stage, {
    instr: B.q === 'read' ? 'Lis la question et réponds en chinois.' : 'Écoute la question et réponds en chinois.',
    promptHtml: qBlock,
    kind: B.a === 'write' ? 'write' : 'speak',
    refs: d.a,
    refsTitle: 'Exemples de réponses',
    revealTitle: 'Réponses possibles',
    micStatus: 'Touche le micro et réponds en chinois',
    sayOnStart: B.q === 'listen' ? d.q.zh : null,
    aiGrade: (ai, answer, mode) => gradeWithAI(ai, d, answer, mode),
    offlineGrade: (answer, mode) => gradeOffline(d, answer, mode),
    unknownText: 'Ta réponse diffère des exemples : compare-la et note-toi.',
    revealPrompt(st) { ['.q-zh', '.q-py', '.fr-q'].forEach(c => $(c, st)?.classList.remove('hidden')); },
    mountPrompt(st) {
      const show = sel => $(sel, st)?.classList.remove('hidden');
      $('.h-py', st)?.addEventListener('click', () => show('.q-py'));
      $('.h-txt', st)?.addEventListener('click', () => { show('.q-zh'); show('.q-py'); });
      $('.h-fr', st)?.addEventListener('click', () => show('.fr-q'));
    },
  }, done);
}

function refsBlock(refs, highlight) {
  return `<div class="qa-answers">${refs.map(a => `<div class="qa-a ${a === highlight ? 'hit' : ''}">
    <div class="qa-zh sm">${a.zh} ${sayText(a.zh, 'small')}</div><div class="py">${esc(a.py)}</div><div class="fr">${esc(a.fr)}</div></div>`).join('')}</div>`;
}

const PUNCT = ['，', '。', '？', '！'];
/**
 * Réponse libre en chinois (dialogues et traduction de phrases).
 * kind 'write' : clavier (汉字 ou pinyin à chiffres) ou tracé des caractères ; 'speak' : micro.
 * Correction par l'IA si une clé est configurée, sinon comparaison aux références.
 */
function respondUI(stage, cfg, done) {
  const st = getSettings(), ai = st.ai || {};
  let closed = false, listening = false, tries = 0, pad = null;
  const inMode = st.qaInput === 'hw' ? 'hw' : 'kb';
  const KB_PH = 'Réponds en 汉字 ou en pinyin (zai4 nar4)';
  const aBlock = cfg.kind === 'write'
    ? `<form class="type-form" autocomplete="off">
        <div class="seg"><button type="button" class="seg-b ${inMode === 'kb' ? 'on' : ''}" data-m="kb">⌨️ Clavier</button><button type="button" class="seg-b ${inMode === 'hw' ? 'on' : ''}" data-m="hw">✍️ Tracer les caractères</button></div>
        <div class="ans-row"><input class="type-in" type="text" placeholder="${cfg.placeholder || KB_PH}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"><button type="button" class="bksp hidden" aria-label="Effacer le dernier caractère">⌫</button></div>
        <div class="punct-row">${PUNCT.map(p => `<button type="button" class="pn" data-p="${p}">${p}</button>`).join('')}</div>
        <div class="py-preview"></div>
        <div class="hw-area hidden"></div>
        <div class="actions"><button type="button" class="btn ghost idk">Je ne sais pas</button><button type="submit" class="btn">Valider</button></div>
      </form>`
    : `<button class="mic" aria-label="Parler"><span class="mic-ico">🎤</span></button>
       <div class="mic-status">${cfg.micStatus || 'Touche le micro et parle en chinois'}</div>
       <div class="actions idk-row"><button class="btn ghost idk">Je ne sais pas</button></div>`;
  stage.innerHTML = `<p class="instr">${cfg.instr}</p>
    ${cfg.promptHtml}${aBlock}
    <div class="result hidden"></div>
    <div class="grader muted small">${aiConfigured(ai) ? `Correction par IA · ${esc(aiLabel(ai))}` : 'Correction : comparaison aux exemples (l\'IA se configure dans les réglages)'}</div>`;
  if (cfg.sayOnStart) say(cfg.sayOnStart);
  cfg.mountPrompt?.(stage);
  const res = $('.result', stage);

  async function evaluate(answer, mode) {
    res.innerHTML = '<div class="grading"><span class="spinner"></span> Correction en cours…</div>';
    res.classList.remove('hidden');
    let g = null, offline = null, aiErr = '';
    if (aiConfigured(ai)) {
      try { g = await cfg.aiGrade(ai, answer, mode); }
      catch (e) { aiErr = e.message || 'Erreur de correction.'; }
    }
    if (closed) return;
    if (!g) offline = cfg.offlineGrade(answer, mode);
    showResult(answer, mode, g, offline, aiErr);
  }

  function showResult(answer, mode, g, offline, aiErr) {
    const verdict = g ? g.verdict : offline.verdict;
    const head = {
      correct: ['ok', '✓ Bonne réponse !'],
      acceptable: ['mid', '≈ Presque !'],
      incorrect: ['ko', '✗ Pas tout à fait'],
      unknown: ['', 'À toi de juger'],
    }[verdict];
    const shown = mode === 'pinyin' ? numberedToMarks(answer) : answer;
    let body = `<div class="muted">${mode === 'speech' ? 'Entendu' : 'Ta réponse'} : « ${esc(shown)} »</div>`;
    if (g) {
      if (g.feedback) body += `<div class="feedback-ai">${esc(g.feedback)}</div>`;
      if (g.corrected && verdict !== 'correct') body += `<div class="answer col"><span class="qa-zh sm">${esc(g.corrected)}</span><span class="py">${esc(g.corrected_pinyin)}</span></div>`;
    } else if (verdict === 'acceptable') {
      body += `<div class="feedback-ai">Les syllabes sont justes, mais vérifie les tons.</div>`;
    } else if (verdict === 'unknown') {
      body += `<div class="feedback-ai">${cfg.unknownText}</div>`;
    }
    if (aiErr) body += `<div class="ai-err">Correction IA indisponible : ${esc(aiErr)} Comparaison simple utilisée.</div>`;
    const ok = verdict === 'correct' || verdict === 'acceptable';
    res.innerHTML = `<div class="verdict-line ${head[0]}">${head[1]}</div>${body}
      <div class="ex-title">${cfg.refsTitle}</div>${refsBlock(cfg.refs, offline?.match)}
      <div class="actions">${verdict === 'unknown'
        ? '<button class="btn ko self-ko">J\'avais faux</button><button class="btn ok self-ok">J\'avais juste</button>'
        : `${!ok ? '<button class="btn ghost retry">Réessayer</button><button class="btn ghost accept">J\'avais juste</button>' : ''}<button class="btn next">Suivant</button>`}</div>`;
    res.classList.remove('hidden');
    cfg.revealPrompt?.(stage);
    if (getSettings().sound) say((offline?.match || cfg.refs[0]).zh);
    const first = tries <= 1;
    $('.next', res)?.addEventListener('click', () => done(ok && first));
    $('.accept', res)?.addEventListener('click', () => done(true));
    $('.self-ok', res)?.addEventListener('click', () => done(true));
    $('.self-ko', res)?.addEventListener('click', () => done(false));
    $('.retry', res)?.addEventListener('click', () => {
      res.classList.add('hidden');
      $('.type-form', stage)?.classList.remove('hidden');
      $('.mic', stage)?.classList.remove('hidden');
      const inp = $('.type-in', stage); if (inp) { inp.value = ''; $('.py-preview', stage).textContent = ''; pad ? pad.clear() : inp.focus(); }
    });
  }

  if (cfg.kind === 'write') {
    const input = $('.type-in', stage), prev = $('.py-preview', stage);
    const refreshPrev = () => { prev.textContent = hasHan(input.value) || !/[a-z]/i.test(input.value) ? '' : numberedToMarks(input.value); };
    input.addEventListener('input', refreshPrev);
    // ponctuation : ajoutée à la position du curseur (ou à la fin en mode tracé)
    $('.punct-row', stage).addEventListener('click', e => {
      const b = e.target.closest('.pn'); if (!b) return;
      if (input.readOnly) input.value += b.dataset.p;
      else { const a = input.selectionStart ?? input.value.length, z = input.selectionEnd ?? a; input.setRangeText(b.dataset.p, a, z, 'end'); input.focus(); }
      refreshPrev();
    });
    // ---- saisie par tracé : chaque caractère tracé puis choisi dans la barre de propositions ----
    const learnedChars = new Set(WORDS.filter(w => isLearned(w.id)).flatMap(w => [...w.hanzi]));
    const setMode = m => {
      setSetting('qaInput', m);
      $$('.seg-b', stage).forEach(b => b.classList.toggle('on', b.dataset.m === m));
      const hw = m === 'hw', area = $('.hw-area', stage);
      area.classList.toggle('hidden', !hw);
      $('.bksp', stage).classList.toggle('hidden', !hw);
      input.readOnly = hw;
      input.placeholder = hw ? 'Trace ci-dessous…' : (cfg.placeholder || KB_PH);
      if (hw && !pad) {
        pad = mountHwPad(area, {
          size: Math.max(220, Math.min(window.innerWidth - 60, 300)),
          prefer: learnedChars,
          onPick: c => { input.value += c; refreshPrev(); },
        });
      }
      if (!hw) setTimeout(() => input.focus(), 50);
    };
    $$('.seg-b', stage).forEach(b => b.addEventListener('click', () => setMode(b.dataset.m)));
    $('.bksp', stage).addEventListener('click', () => { input.value = [...input.value].slice(0, -1).join(''); refreshPrev(); });
    if (inMode === 'hw') setMode('hw');
    $('.type-form', stage).addEventListener('submit', e => {
      e.preventDefault(); const v = input.value.trim(); if (!v || !/[\p{L}]/u.test(v)) return;
      input.blur(); tries++; $('.type-form', stage).classList.add('hidden');
      evaluate(v, hasHan(v) ? 'hanzi' : 'pinyin');
    });
    $('.idk', stage).addEventListener('click', () => reveal());
  } else {
    const mic = $('.mic', stage), status = $('.mic-status', stage);
    mic.addEventListener('click', async () => {
      if (listening) { stopListening(); return; }
      listening = true; mic.classList.add('on'); status.textContent = "J'écoute… parle en chinois"; res.classList.add('hidden');
      let matches = [], err = '';
      try { matches = await listen(); } catch (e) { err = sttMessage(e); }
      listening = false; if (closed) return;
      mic.classList.remove('on');
      const text = (matches[0] || '').trim();
      if (!text) { status.textContent = err || "Je n'ai rien entendu. Touche le micro et réessaie."; return; }
      status.textContent = ''; tries++; mic.classList.add('hidden'); $('.idk-row', stage).classList.add('hidden');
      evaluate(text, 'speech');
    });
    $('.idk', stage).addEventListener('click', () => reveal());
  }
  function reveal() {
    $('.type-form', stage)?.classList.add('hidden'); $('.mic', stage)?.classList.add('hidden'); $('.idk-row', stage)?.classList.add('hidden');
    cfg.revealPrompt?.(stage);
    res.innerHTML = `<div class="verdict-line">${cfg.revealTitle}</div>${refsBlock(cfg.refs)}<div class="actions"><button class="btn next">Suivant</button></div>`;
    res.classList.remove('hidden');
    say(cfg.refs[0].zh);
    $('.next', res).addEventListener('click', () => done(false));
  }
  return () => { closed = true; pad?.destroy(); if (listening) stopListening(); };
}

// ---------- Traduction de phrases (français -> chinois écrit ou oral) ----------
const TR_KIND = {
  w: { skill: 'tr.w', title: 'Phrases à traduire', back: '#/trad/ecrit', kind: 'write' },
  o: { skill: 'tr.o', title: 'Phrases à dire', back: '#/trad/oral', kind: 'speak' },
};
function trPlay(k) {
  const T = TR_KIND[k]; if (!T) return go('#/trad');
  const st = getSettings();
  const pool = st.pool === 'single' ? 'learned' : st.pool;
  const items = buildSentenceSession(T.skill, st.size, pool, st.lessons);
  if (!items.length) {
    app.innerHTML = `${header(T.title, T.back)}<main class="stage"></main>`;
    const cur = currentLesson();
    return emptyState($('.stage'), pool === 'learned'
      ? 'Pas encore de phrase avec tes mots appris : les premières arrivent vers la fin de la leçon 5.'
      : 'Aucune phrase dans cette sélection.', pool === 'learned' ? `#/learn/${cur}` : T.back, pool === 'learned' ? `Leçon ${cur}` : 'Changer la sélection');
  }
  const results = [];
  return stepper({
    back: T.back, steps: items,
    onStep(stage, s, i, next) {
      return respondUI(stage, {
        instr: T.kind === 'write' ? 'Traduis cette phrase en chinois.' : 'Dis cette phrase en chinois.',
        promptHtml: `<div class="prompt-card qa-q"><div class="fr-prompt">${esc(s.fr)}</div>
          <div class="hint">${s.n} mot${s.n > 1 ? 's' : ''} chinois</div></div>`,
        kind: T.kind,
        placeholder: 'Traduis en 汉字 ou en pinyin (wo3 qu4)',
        micStatus: 'Touche le micro et dis la phrase en chinois',
        refs: [s],
        refsTitle: 'Traduction de référence',
        revealTitle: 'Traduction',
        aiGrade: (ai, answer, mode) => gradeTranslationWithAI(ai, s, answer, mode),
        offlineGrade: (answer, mode) => gradeOffline({ a: [s] }, answer, mode),
        unknownText: 'Ta traduction diffère de la référence : compare-la et note-toi.',
      }, ok => { grade(T.skill, s.id, ok); results.push({ s, correct: ok }); next(); });
    },
    onEnd(stage) {
      const ok = results.filter(r => r.correct).length;
      stage.innerHTML = `<div class="summary">
        ${ring(ok / results.length, 130)}
        <h2>${ok} / ${results.length} réussies</h2>
        <ul class="res">${results.map(r => `<li class="${r.correct ? 'ok' : 'ko'}"><span class="mid"><span class="qa-zh sm">${r.s.zh}</span><span class="fr">${esc(r.s.fr)}</span></span><span class="mark">${r.correct ? '✓' : '✗'}</span></li>`).join('')}</ul>
        <div class="actions"><a class="btn ghost" href="${T.back}">Terminer</a><button class="btn again">Nouvelle séance</button></div>
      </div>`;
      $('.again', stage).addEventListener('click', () => render());
    },
  });
}

// ---------- Réglages ----------
function settingsPage() {
  const st = getSettings(), ai = { provider: 'anthropic', key: '', model: '', ...(st.ai || {}) };
  app.innerHTML = `${header('Réglages')}
  <section class="card settings">
    <h2>Correction par IA (dialogues)</h2>
    <p class="muted">L'IA juge si ta réponse convient même si elle diffère des exemples, repère tes erreurs (tons compris) et t'explique en français. Sans clé, l'appli compare simplement ta réponse aux exemples.</p>
    <div class="set"><span>Fournisseur</span>${chips('provider', Object.entries(PROVIDERS).map(([k, p]) => [k, p.label]), ai.provider)}</div>
    <div class="set"><span>Clé API</span><input class="field key" type="password" autocomplete="off" spellcheck="false" placeholder="${PROVIDERS[ai.provider].keyHint}" value="${esc(ai.key)}">
      <small class="muted">Créée sur <span class="console">${PROVIDERS[ai.provider].console}</span>. Elle reste sur ce téléphone et n'est jamais exportée.</small></div>
    <div class="set"><span>Modèle</span><input class="field model" type="text" autocomplete="off" spellcheck="false" placeholder="${PROVIDERS[ai.provider].model}" value="${esc(ai.model)}">
      <small class="muted">Laisse vide pour le modèle conseillé (économique et fiable).</small></div>
    <div class="actions"><button class="btn ghost clear">Effacer la clé</button><button class="btn save">Enregistrer et tester</button></div>
    <div class="test-status"></div>
  </section>
  <section class="card">
    <h2>Progression</h2>
    <a class="btn ghost" href="#/backup">Sauvegarde et restauration</a>
  </section>`;
  let provider = ai.provider;
  bindChips((k, v) => {
    provider = v;
    $('.key').placeholder = PROVIDERS[v].keyHint; $('.model').placeholder = PROVIDERS[v].model; $('.console').textContent = PROVIDERS[v].console;
  });
  const status = $('.test-status');
  $('.clear').addEventListener('click', () => { $('.key').value = ''; setSetting('ai', { provider, key: '', model: $('.model').value.trim() }); status.textContent = 'Clé effacée.'; status.className = 'test-status'; });
  $('.save').addEventListener('click', async () => {
    const cfg = { provider, key: $('.key').value.trim(), model: $('.model').value.trim() };
    setSetting('ai', cfg);
    if (!cfg.key) { status.textContent = 'Enregistré. Sans clé, la correction compare aux exemples.'; status.className = 'test-status'; return; }
    status.innerHTML = '<span class="spinner"></span> Test en cours…'; status.className = 'test-status';
    try {
      const r = await testAI(cfg);
      status.textContent = `✓ Connexion réussie (${PROVIDERS[provider].label}, verdict de test : ${r.verdict}).`; status.className = 'test-status ok';
    } catch (e) {
      status.textContent = '✗ ' + (e.message || 'Échec du test.'); status.className = 'test-status ko';
    }
  });
}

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
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const query = new URLSearchParams(qs || '');
  const [p0, p1, p2] = path.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (!p0) home();
  else if (p0 === 'list') lessons();
  else if (p0 === 'words') allWords();
  else if (p0 === 'lesson') lesson(p1);
  else if (p0 === 'learn') cleanup = learn(p1) || null;
  else if (p0 === 'trace') cleanup = traceWord(p1) || null;
  else if (p0 === 'word') word(p1);
  else if (p0 === 'trad' && p1 === 'ecrit') tradEcrit();
  else if (p0 === 'comp' && p1 === 'ecrit') compEcrit();
  else if (p0 === 'comp' && p1 === 'oral') compOral();
  else if (p0 === 'trad' && p1 === 'oral') tradOral();
  else if (p0 === 'comp') comp();
  else if (p0 === 'trad') trad();
  else if (p0 === 'play') cleanup = play(p1, query) || null;
  else if (p0 === 'review') cleanup = review() || null;
  else if (p0 === 'qa' && p1 === 'play') cleanup = qaPlay(p2) || null;
  else if (p0 === 'qa') qa();
  else if (p0 === 'settings') settingsPage();
  else if (p0 === 'tr') cleanup = trPlay(p1) || null;
  else if (p0 === 'backup') backup();
  else home();
}
window.addEventListener('hashchange', render);
render();
