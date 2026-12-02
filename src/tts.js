// Prononciation : fichiers MP3 embarqués dans l'appli (public/audio), générés à la compilation
// pour chaque mot et chaque phrase des dialogues. Aucune dépendance au moteur vocal du téléphone.
// Dans un navigateur sans ces fichiers (aperçu), repli sur la synthèse du navigateur.
import { Capacitor } from '@capacitor/core';

let index = null;
const player = new Audio();

async function getIndex() {
  if (!index) {
    index = fetch('audio/index.json')
      .then(r => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : {}))
      .then(o => (Array.isArray(o) ? Object.fromEntries(o.map(w => [w, `${w}.mp3`])) : o || {}))
      .catch(() => ({}));
  }
  return index;
}

export async function hasAudio(text) { return !!(await getIndex())[text]; }

// rate : 0.8 = vitesse normale, < 0.7 = lent
export async function speak(text, rate = 0.8) {
  const idx = await getIndex();
  const rel = idx[text];
  if (rel) {
    player.pause();
    player.src = 'audio/' + rel.split('/').map(encodeURIComponent).join('/');
    player.playbackRate = rate < 0.7 ? 0.75 : 1;
    try { player.preservesPitch = true; } catch {}
    await player.play();
    return;
  }
  if (!Capacitor.isNativePlatform() && window.speechSynthesis) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN'; u.rate = rate;
    speechSynthesis.speak(u);
    return;
  }
  throw new Error('Son indisponible pour « ' + text + ' »');
}
