// Progression d'apprentissage, stockée sur le téléphone (localStorage de la WebView).
// Modèle : progress[compétence][idMot] = { box, ok, ko, last, due }
// Compétences prévues pour les phases suivantes (même structure) :
//   fr2zw.*  français écrit -> chinois écrit   (phase 1 : cards, qcm, write)
//   fr2zo    français écrit -> chinois oral
//   zw2fr    chinois écrit -> français
//   zo2fr    chinois oral -> français
//   qa.*     questions / réponses
import WORDS from './data/hsk1.json';

export { WORDS };

const KEY = 'hsk1-progress-v1';
const SETTINGS_KEY = 'hsk1-settings-v2';
const DAY = 24 * 3600 * 1000;
// Intervalle de révision (jours) selon la boîte de Leitner 0..5
const INTERVALS = [0, 0.3, 1, 3, 7, 16];
export const MAX_BOX = 5;
export const MASTERED_BOX = 4;

export const SKILLS = {
  'fr2zw.cards': { label: 'Fiches', group: 'prod' },
  'fr2zw.qcm': { label: 'QCM', group: 'prod' },
  'fr2zw.write': { label: 'Écriture', group: 'prod' },
  'zw2fr.cards': { label: 'Fiches', group: 'comp' },
  'zw2fr.qcm': { label: 'QCM du sens', group: 'comp' },
  'zw2fr.type': { label: 'Saisie en français', group: 'comp' },
  'zw2fr.tone': { label: 'Pinyin & tons', group: 'comp' },
  'zo2fr.cards': { label: 'Fiches audio', group: 'oralc' },
  'zo2fr.qcm': { label: 'QCM à l\'écoute', group: 'oralc' },
  'zo2fr.hz': { label: 'Son → caractère', group: 'oralc' },
  'fr2zo.say': { label: 'Dire le mot', group: 'oralp', weight: 2 },
  'fr2zo.repeat': { label: 'Répéter', group: 'oralp' },
};
export const GROUPS = {
  prod: 'Français → chinois écrit', comp: 'Chinois écrit → français',
  oralc: 'Chinois oral → français', oralp: 'Français → chinois oral',
};
export const FUTURE_SKILLS = [{ label: 'Questions / réponses' }];

function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
let progress = load(KEY, {});
let settings = Object.assign(
  { size: 10, pool: 'learned', outline: false, pinyin: false, sound: true, cpinyin: false, rate: 0.8 },
  load(SETTINGS_KEY, {}),
);

function save() { try { localStorage.setItem(KEY, JSON.stringify(progress)); } catch {} }
export function getSettings() { return settings; }
export function setSetting(k, v) {
  settings = { ...settings, [k]: v };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}

export function rec(skill, id) {
  return progress[skill]?.[id] ?? { box: 0, ok: 0, ko: 0, last: 0, due: 0 };
}

export function grade(skill, id, correct) {
  const r = { ...rec(skill, id) };
  if (correct) { r.ok++; r.box = Math.min(MAX_BOX, r.box + 1); }
  else { r.ko++; r.box = r.box > 2 ? 1 : Math.max(1, r.box - 1); }
  r.last = Date.now();
  r.due = r.last + INTERVALS[r.box] * DAY;
  (progress[skill] ??= {})[id] = r;
  save();
  return r;
}

// Scores de maîtrise d'un mot (0..1), par groupe. L'écriture et « dire le mot » comptent double.
const W8 = { 'fr2zw.write': 2 };
export function groupScore(g, id) {
  let sum = 0, tot = 0;
  for (const [k, s] of Object.entries(SKILLS)) if (s.group === g) {
    const w = s.weight ?? W8[k] ?? 1; sum += w * rec(k, id).box; tot += w * MAX_BOX;
  }
  return tot ? sum / tot : 0;
}
export const prodScore = id => groupScore('prod', id);
export const compScore = id => groupScore('comp', id);
export const writtenScore = id => (prodScore(id) + compScore(id)) / 2;
export const oralScore = id => (groupScore('oralc', id) + groupScore('oralp', id)) / 2;
export function wordScore(id) { return (writtenScore(id) + oralScore(id)) / 2; }

export function stats() {
  const out = {};
  for (const s of Object.keys(SKILLS)) {
    let seen = 0, mastered = 0;
    for (const w of WORDS) { const r = rec(s, w.id); if (r.last) seen++; if (r.box >= MASTERED_BOX) mastered++; }
    out[s] = { seen, mastered };
  }
  out.score = WORDS.reduce((a, w) => a + wordScore(w.id), 0) / WORDS.length;
  return out;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Construit une séance : d'abord les mots à réviser (échéance passée, les plus faibles d'abord),
// puis des mots nouveaux, puis des mots pas encore maîtrisés.
export function buildSession(skill, size, pool = 'all') {
  const now = Date.now();
  let candidates = WORDS;
  if (pool === 'learned') candidates = WORDS.filter(w => isLearned(w.id));
  if (pool === 'single') candidates = WORDS.filter(w => isLearned(w.id) && [...w.hanzi].length === 1);
  if (pool === 'errors') candidates = WORDS.filter(w => rec(skill, w.id).ko > 0 && rec(skill, w.id).box < MASTERED_BOX);
  const due = [], fresh = [], rest = [];
  for (const w of candidates) {
    const r = rec(skill, w.id);
    if (!r.last) fresh.push(w);
    else if (r.due <= now) due.push(w);
    else if (r.box < MAX_BOX) rest.push(w);
  }
  due.sort((a, b) => rec(skill, a.id).box - rec(skill, b.id).box || rec(skill, a.id).due - rec(skill, b.id).due);
  rest.sort((a, b) => rec(skill, a.id).due - rec(skill, b.id).due);
  const picked = [...due, ...shuffle(fresh), ...rest].slice(0, size);
  return shuffle(picked);
}

// Mots dont la traduction française est identique (hors précision entre parenthèses) :
// à exclure comme distracteurs du QCM.
const base = fr => fr.replace(/\s*\(.*?\)\s*/g, ' ').trim().toLowerCase();
export function distractors(word, n = 3) {
  const b = base(word.fr);
  const len = [...word.hanzi].length;
  const pool = WORDS.filter(w => w.id !== word.id && base(w.fr) !== b && !w.hanzi.includes(word.hanzi) && !word.hanzi.includes(w.hanzi));
  // privilégie des mots de même longueur et partageant un caractère (plus piégeux)
  const scored = shuffle([...pool]).map(w => ({
    w, s: ([...w.hanzi].length === len ? 2 : 0) + ([...w.hanzi].some(c => word.hanzi.includes(c)) ? 1.5 : 0) + Math.random(),
  }));
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, n).map(x => x.w);
}

// ---------- Parcours d'apprentissage ----------
export const BY_RANK = [...WORDS].sort((a, b) => a.rank - b.rank);
export const LESSON_COUNT = Math.max(...WORDS.map(w => w.lesson));
export function lessonWords(n) { return BY_RANK.filter(w => w.lesson === n); }
export function isLearned(id) { return !!rec('learn', id).last; }
export function markLearned(id) {
  if (isLearned(id)) return;
  (progress.learn ??= {})[id] = { box: 1, ok: 1, ko: 0, last: Date.now(), due: 0 };
  save();
}
export function learnedCount() { return WORDS.filter(w => isLearned(w.id)).length; }
export function lessonState(n) {
  const ws = lessonWords(n);
  const learned = ws.filter(w => isLearned(w.id)).length;
  return { total: ws.length, learned, done: learned === ws.length, score: ws.reduce((a, w) => a + wordScore(w.id), 0) / ws.length };
}
export function currentLesson() {
  for (let n = 1; n <= LESSON_COUNT; n++) if (!lessonState(n).done) return n;
  return LESSON_COUNT;
}

export function resetProgress() { progress = {}; save(); }
export function exportProgress() { return JSON.stringify({ v: 1, progress, settings }); }
export function importProgress(json) {
  const d = JSON.parse(json);
  if (!d || typeof d.progress !== 'object') throw new Error('Fichier invalide');
  progress = d.progress; save();
}
