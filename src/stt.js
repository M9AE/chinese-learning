// Reconnaissance vocale (chinois mandarin).
// Sur Android : moteur de reconnaissance du téléphone via le plugin Capacitor.
// Dans un navigateur : Web Speech API (aperçu). Renvoie la liste des transcriptions possibles.
import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

const MESSAGES = {
  'No match': "Je n'ai pas compris. Parle un peu plus fort et articule.",
  'No speech input': "Je n'ai rien entendu. Touche le micro puis parle.",
  "Didn't understand, please try again.": "Je n'ai pas compris, réessaie.",
  'Network error': 'Pas de connexion : télécharge la reconnaissance vocale chinoise hors ligne (voir l\'aide).',
  'Network timeout': 'Connexion trop lente : essaie la reconnaissance hors ligne.',
  'error from server': 'Le service de reconnaissance ne répond pas.',
  'Insufficient permissions': "L'appli n'a pas accès au micro.",
  'RecognitionService busy': 'Le micro est déjà utilisé, réessaie dans un instant.',
};
export const sttMessage = e => MESSAGES[e?.message] || e?.message || 'Erreur de reconnaissance vocale.';

let webRec = null;
export async function listen() {
  if (window.__fakeSTT) return window.__fakeSTT(); // tests automatisés
  if (Capacitor.isNativePlatform()) {
    const { available } = await SpeechRecognition.available();
    if (!available) throw new Error("Reconnaissance vocale indisponible sur ce téléphone (installe ou active l'appli Google).");
    let p = await SpeechRecognition.checkPermissions();
    if (p.speechRecognition !== 'granted') p = await SpeechRecognition.requestPermissions();
    if (p.speechRecognition !== 'granted') throw new Error("Autorise le micro pour l'appli dans les paramètres Android.");
    const r = await SpeechRecognition.start({ language: 'zh-CN', maxResults: 5, popup: false, partialResults: false });
    return r?.matches || [];
  }
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) throw new Error('Reconnaissance vocale indisponible dans ce navigateur.');
  return new Promise((resolve, reject) => {
    let done = false;
    webRec = new R();
    webRec.lang = 'zh-CN'; webRec.maxAlternatives = 5; webRec.interimResults = false;
    webRec.onresult = e => { done = true; resolve([...e.results[0]].map(a => a.transcript)); };
    webRec.onerror = e => { done = true; reject(new Error(e.error === 'no-speech' ? 'No speech input' : e.error)); };
    webRec.onend = () => { if (!done) resolve([]); };
    webRec.start();
  });
}

export async function stopListening() {
  try {
    if (Capacitor.isNativePlatform()) await SpeechRecognition.stop();
    else webRec?.stop();
  } catch {}
}
