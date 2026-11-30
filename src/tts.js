// Prononciation : synthèse vocale native d'Android (plugin Capacitor),
// avec repli sur la synthèse du navigateur pour l'aperçu web.
import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';

export async function speak(text, rate = 0.8) {
  if (Capacitor.isNativePlatform()) {
    try { await TextToSpeech.stop(); } catch {}
    await TextToSpeech.speak({ text, lang: 'zh-CN', rate, pitch: 1, volume: 1, category: 'playback' });
    return;
  }
  if (!('speechSynthesis' in window)) throw new Error('Synthèse vocale indisponible');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'zh-CN'; u.rate = rate;
  speechSynthesis.speak(u);
}
