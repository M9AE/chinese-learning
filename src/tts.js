// Prononciation : fichiers MP3 embarqués dans l'appli (public/audio/<mot>.mp3),
// générés à la compilation. Aucune dépendance au moteur vocal du téléphone.
// Dans un navigateur sans ces fichiers (aperçu), repli sur la synthèse du navigateur.
let index = null;
const player = new Audio();

async function available() {
  if (!index) {
    index = fetch('audio/index.json').then(r => (r.ok ? r.json() : [])).then(a => new Set(a)).catch(() => new Set());
  }
  return index;
}

// rate : 0.8 = vitesse normale, < 0.7 = lent
export async function speak(text, rate = 0.8) {
  const set = await available();
  if (set.has(text)) {
    player.pause();
    player.src = `audio/${encodeURIComponent(text)}.mp3`;
    player.playbackRate = rate < 0.7 ? 0.7 : 1;
    try { player.preservesPitch = true; } catch {}
    await player.play();
    return;
  }
  if ('speechSynthesis' in window && window.speechSynthesis) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN'; u.rate = rate;
    speechSynthesis.speak(u);
    return;
  }
  throw new Error('Son indisponible pour « ' + text + ' »');
}
