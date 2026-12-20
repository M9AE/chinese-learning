// Correction des réponses aux dialogues par un modèle de langage (Anthropic ou OpenAI),
// avec repli sur une comparaison hors ligne si aucune clé n'est configurée ou si l'appel échoue.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { hasHan, hanOnly, matchPinyin } from './lang.js';

export const PROVIDERS = {
  anthropic: {
    label: 'Anthropic (Claude)',
    model: 'claude-haiku-5-5',
    url: 'https://api.anthropic.com/v1/messages',
    keyHint: 'sk-ant-…',
    console: 'console.anthropic.com',
  },
  openai: {
    label: 'OpenAI',
    model: 'gpt-5.4-mini',
    url: 'https://api.openai.com/v1/chat/completions',
    keyHint: 'sk-…',
    console: 'platform.openai.com',
  },
};

const VERDICTS = ['correct', 'acceptable', 'incorrect'];
const ISSUES = ['sens', 'grammaire', 'vocabulaire', 'tons', 'incomplet', 'hors_sujet', 'orthographe'];

// ---------- Consigne ----------
const SYSTEM = `You are a meticulous but encouraging Mandarin Chinese teacher. You grade the answers of a French-speaking beginner (HSK level 1) in a travel conversation app.
The learner reads or hears a short question in Chinese and must answer it in Chinese.

You receive a JSON object:
- question: the question in Chinese characters; question_fr: its French translation;
- reference_answers: examples of good answers (characters, pinyin, French). They are examples only, NOT the only acceptable answers;
- answer_mode: "hanzi" (typed Chinese characters), "pinyin" (typed pinyin: tones as marks like bù or as digits like bu4; digit 5 or no digit = neutral tone), or "speech" (transcript produced by an automatic speech recognizer);
- learner_answer: what the learner produced.

Decide whether learner_answer is an appropriate answer to the question.

Rules:
1. Any reply a native speaker would accept as sensible and grammatical is correct, even if it differs from the references, is very short (在那儿。, 对。, 两个。) or states other facts (another time, number, place, yes instead of no).
2. Ignore punctuation, spaces, capitalization, and simplified/traditional character differences.
3. answer_mode "speech": the text comes from a speech recognizer. Ignore homophone character errors (他/她/它, 在/再, 的/得/地, 哪/那 when the context is clear), repeated words and missing punctuation; judge what the learner most likely said. Never judge tones in speech mode.
4. answer_mode "pinyin": check the syllables and the tones. A wrong tone on a syllable whose meaning stays clear gives "acceptable" with issue "tones". Tone sandhi written either way is correct (不 bù/bú, 一 yī/yí/yì, 你好 nǐhǎo/níhǎo). No tones written at all gives "acceptable" with issue "tones".
5. verdict:
   - "correct": appropriate and grammatical;
   - "acceptable": understandable and appropriate but with a small mistake (a wrong tone, a missing 了 or 的, slightly unnatural word order, a wrong measure word);
   - "incorrect": does not answer the question, wrong meaning, unclear, or not Chinese.
6. Words beyond HSK 1 are allowed when they are correct.
7. "understood": the learner's answer rewritten in Chinese characters as you understood it (convert pinyin or a speech transcript to the most likely characters).
8. "corrected": if the verdict is "correct", the learner's answer in clean characters; otherwise the closest correct and natural answer, using simple HSK 1 words.
9. "corrected_pinyin": the pinyin of "corrected", with tone marks, words separated by spaces.
10. "feedback": in French, addressing the learner as "tu", one or two short sentences (30 words max). If correct, confirm briefly (optionally one useful tip). Otherwise name the precise problem (which word or which tone) and how to fix it. Never write English.
11. "issues": an array with zero or more of: "sens", "grammaire", "vocabulaire", "tons", "incomplet", "hors_sujet", "orthographe".

Reply with ONLY one JSON object, without markdown, exactly in this shape:
{"verdict":"correct|acceptable|incorrect","understood":"…","corrected":"…","corrected_pinyin":"…","feedback":"…","issues":[]}`;

const SYSTEM_TR = `You are a meticulous but encouraging Mandarin Chinese teacher. You grade a French-speaking beginner (HSK level 1) who translates short French sentences into Chinese in a travel conversation app.

You receive a JSON object:
- french: the sentence to translate;
- reference_translations: correct translations (characters and pinyin). They are examples only, NOT the only acceptable translations;
- answer_mode: "hanzi" (typed or hand-drawn Chinese characters), "pinyin" (typed pinyin: tones as marks like bù or as digits like bu4; digit 5 or no digit = neutral tone), or "speech" (transcript produced by an automatic speech recognizer);
- learner_answer: the learner's translation.

Decide whether learner_answer is a correct Chinese translation of the French sentence.

Rules:
1. Accept any natural, grammatical translation that conveys the same meaning, even if it differs from the references: synonyms (这儿/这里, 看见/看到), another natural word order, a subject left out when natural, 吗 instead of an A-not-A question, 块 instead of 元.
2. Some French sentences are short replies whose exact Chinese depends on context: accept any translation that fits the French meaning.
3. Ignore punctuation, spaces, capitalization, and simplified/traditional character differences.
4. answer_mode "speech": ignore homophone character errors (他/她/它, 在/再, 的/得/地) and repeated words; judge what the learner most likely said. Never judge tones in speech mode.
5. answer_mode "pinyin": check the syllables and the tones. A wrong tone on a syllable whose meaning stays clear gives "acceptable" with issue "tones". Tone sandhi written either way is correct (不 bù/bú, 一 yī/yí/yì). No tones written at all gives "acceptable" with issue "tones".
6. verdict:
   - "correct": same meaning, natural and grammatical;
   - "acceptable": understandable with a small mistake (a wrong tone, a missing 了 or 的, slightly unnatural word order, a wrong measure word, a small nuance lost);
   - "incorrect": different meaning, an important word missing or wrong, unclear, or not Chinese.
7. "understood": the learner's answer rewritten in Chinese characters as you understood it.
8. "corrected": if the verdict is "correct", the learner's answer in clean characters; otherwise the closest correct and natural translation, using simple HSK 1 words.
9. "corrected_pinyin": the pinyin of "corrected", with tone marks, words separated by spaces.
10. "feedback": in French, addressing the learner as "tu", one or two short sentences (30 words max). If correct, confirm briefly (optionally one useful tip). Otherwise name the precise problem (which word, which tone, which word order) and how to fix it. Never write English.
11. "issues": an array with zero or more of: "sens", "grammaire", "vocabulaire", "tons", "incomplet", "hors_sujet", "orthographe".

Reply with ONLY one JSON object, without markdown, exactly in this shape:
{"verdict":"correct|acceptable|incorrect","understood":"…","corrected":"…","corrected_pinyin":"…","feedback":"…","issues":[]}`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'understood', 'corrected', 'corrected_pinyin', 'feedback', 'issues'],
  properties: {
    verdict: { type: 'string', enum: VERDICTS },
    understood: { type: 'string' },
    corrected: { type: 'string' },
    corrected_pinyin: { type: 'string' },
    feedback: { type: 'string' },
    issues: { type: 'array', items: { type: 'string', enum: ISSUES } },
  },
};

export class AIError extends Error {
  constructor(message, kind = 'other') { super(message); this.kind = kind; }
}

// ---------- Transport (HTTP natif sur Android : pas de souci de CORS) ----------
async function post(url, headers, body, timeoutMs = 30000) {
  try {
    if (Capacitor.isNativePlatform()) {
      const r = await CapacitorHttp.post({ url, headers, data: body, connectTimeout: timeoutMs, readTimeout: timeoutMs });
      let data = r.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch {} }
      return { status: r.status, data };
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
      const data = await r.json().catch(() => null);
      return { status: r.status, data };
    } finally { clearTimeout(timer); }
  } catch (e) {
    throw new AIError(e?.name === 'AbortError' ? 'Délai dépassé : la correction a pris trop de temps.' : 'Pas de connexion internet.', 'network');
  }
}

function httpError(status, data) {
  const apiMsg = data?.error?.message || data?.message || '';
  if (status === 401 || status === 403) return new AIError('Clé API refusée : vérifie-la dans les réglages.', 'key');
  if (status === 404) return new AIError(`Modèle introuvable : vérifie son nom dans les réglages. ${apiMsg}`.trim(), 'model');
  if (status === 429) return new AIError('Trop de demandes ou crédit épuisé chez le fournisseur.', 'quota');
  if (status === 400) return new AIError(`Requête refusée par l'API : ${apiMsg || 'paramètre invalide'}.`, 'request');
  if (status >= 500) return new AIError('Le service de correction est surchargé, réessaie dans un instant.', 'server');
  return new AIError(`Erreur ${status} ${apiMsg}`.trim(), 'other');
}

// Extrait et valide l'objet JSON renvoyé par le modèle.
export function parseGrade(text) {
  if (typeof text !== 'string') throw new AIError('Réponse vide du modèle.', 'parse');
  const cleaned = text.replace(/```(?:json)?/g, '');
  const a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}');
  if (a < 0 || b <= a) throw new AIError('Réponse du modèle illisible.', 'parse');
  let o;
  try { o = JSON.parse(cleaned.slice(a, b + 1)); } catch { throw new AIError('Réponse du modèle illisible.', 'parse'); }
  const verdict = String(o.verdict || '').toLowerCase().trim();
  if (!VERDICTS.includes(verdict)) throw new AIError('Verdict du modèle invalide.', 'parse');
  const str = v => (typeof v === 'string' ? v.trim() : '');
  return {
    verdict,
    understood: str(o.understood),
    corrected: str(o.corrected),
    corrected_pinyin: str(o.corrected_pinyin),
    feedback: str(o.feedback).slice(0, 400),
    issues: Array.isArray(o.issues) ? o.issues.filter(i => ISSUES.includes(i)) : [],
  };
}

async function callAnthropic(cfg, userMsg, system = SYSTEM) {
  const { status, data } = await post(PROVIDERS.anthropic.url, {
    'content-type': 'application/json',
    'x-api-key': cfg.key,
    'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true',
  }, {
    model: cfg.model || PROVIDERS.anthropic.model,
    max_tokens: 2048,
    system,
    messages: [{ role: 'user', content: userMsg }],
  });
  if (status !== 200) throw httpError(status, data);
  const text = (data?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
  return parseGrade(text);
}

async function callOpenAI(cfg, userMsg, system = SYSTEM) {
  const { status, data } = await post(PROVIDERS.openai.url, {
    'content-type': 'application/json',
    authorization: `Bearer ${cfg.key}`,
  }, {
    model: cfg.model || PROVIDERS.openai.model,
    messages: [{ role: 'system', content: system }, { role: 'user', content: userMsg }],
    response_format: { type: 'json_schema', json_schema: { name: 'correction', strict: true, schema: SCHEMA } },
    max_completion_tokens: 2048,
  });
  if (status !== 200) throw httpError(status, data);
  const msg = data?.choices?.[0]?.message;
  if (msg?.refusal) throw new AIError('Le modèle a refusé de corriger.', 'parse');
  return parseGrade(msg?.content);
}

const cache = new Map();
export function aiConfigured(cfg) { return !!(cfg && cfg.key && cfg.key.trim().length > 10 && PROVIDERS[cfg.provider]); }

/**
 * Corrige une réponse avec l'IA.
 * mode : 'hanzi' | 'pinyin' | 'speech'
 */
export async function gradeWithAI(cfg, dialogue, answer, mode) {
  return runGrade(cfg, `qa|${dialogue.id}|${mode}|${answer}`, SYSTEM, JSON.stringify({
    question: dialogue.q.zh,
    question_fr: dialogue.q.fr,
    reference_answers: dialogue.a.map(a => ({ zh: a.zh, pinyin: a.py, fr: a.fr })),
    answer_mode: mode,
    learner_answer: answer,
  }));
}

// Traduction d'une phrase française en chinois
export async function gradeTranslationWithAI(cfg, sentence, answer, mode) {
  return runGrade(cfg, `tr|${sentence.id}|${mode}|${answer}`, SYSTEM_TR, JSON.stringify({
    french: sentence.fr,
    reference_translations: [{ zh: sentence.zh, pinyin: sentence.py }],
    answer_mode: mode,
    learner_answer: answer,
  }));
}

async function runGrade(cfg, key, system, userMsg) {
  const ck = `${cfg.provider}|${cfg.model}|${key}`;
  if (cache.has(ck)) return cache.get(ck);
  const call = cfg.provider === 'openai' ? callOpenAI : callAnthropic;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await call({ ...cfg, key: cfg.key.trim() }, userMsg, system);
      cache.set(ck, r);
      return r;
    } catch (e) {
      lastErr = e;
      // on ne réessaie que les erreurs passagères
      if (!(e instanceof AIError) || !['parse', 'server', 'network'].includes(e.kind)) break;
      await new Promise(r => setTimeout(r, 1200));
    }
  }
  throw lastErr;
}

// Test de la clé depuis les réglages
export async function testAI(cfg) {
  const d = { id: 'test', q: { zh: '你好吗？', fr: 'Comment vas-tu ?' }, a: [{ zh: '我很好。', py: 'Wǒ hěn hǎo.', fr: 'Je vais bien.' }] };
  return gradeWithAI(cfg, d, 'wo3 hen3 hao3', 'pinyin');
}

// ---------- Repli hors ligne : comparaison avec les réponses de référence ----------
// Renvoie { verdict: 'correct' | 'acceptable' | 'unknown', match }
export function gradeOffline(dialogue, answer, mode) {
  if (mode === 'speech' || hasHan(answer)) {
    const a = hanOnly(answer);
    for (const ref of dialogue.a) {
      const r = hanOnly(ref.zh);
      if (a === r || (mode === 'speech' && (a.includes(r) && a.length <= r.length + 2))) return { verdict: 'correct', match: ref };
    }
    return { verdict: 'unknown' };
  }
  let tonesOnly = null;
  for (const ref of dialogue.a) {
    const m = matchPinyin(answer, ref.syl, ref.sh);
    if (m.letters && m.ok) return { verdict: 'correct', match: ref };
    if (m.letters) tonesOnly ??= { verdict: 'acceptable', match: ref, tones: m.tones };
  }
  return tonesOnly || { verdict: 'unknown' };
}
