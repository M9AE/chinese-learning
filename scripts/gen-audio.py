"""Génère la prononciation (MP3) des mots HSK et des phrases des dialogues.

Lancé par GitHub Actions avant le build : l'appli embarque ses sons et ne dépend pas
du moteur de synthèse vocale du téléphone (fonctionne hors ligne, en Chine aussi).

  public/audio/w/<mot>.mp3        mots
  public/audio/s/<empreinte>.mp3  phrases des dialogues
  public/audio/index.json         { texte: chemin }

Voix : Microsoft Edge neural (réglable avec la variable ZH_VOICE), repli sur Google (gTTS).
Voix chinoises disponibles : zh-CN-YunyangNeural (homme, diction de présentateur, très nette),
zh-CN-XiaoxiaoNeural (femme, naturelle), zh-CN-YunxiNeural (homme, jeune), zh-CN-XiaoyiNeural (femme).
Les fichiers déjà présents (cache) sont conservés : seuls les manquants sont générés.
Usage : python scripts/gen-audio.py
"""
import asyncio, hashlib, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'audio')
VOICE = os.environ.get('ZH_VOICE', 'zh-CN-YunyangNeural')
RATE_WORD = os.environ.get('ZH_RATE_WORD', '-25%')       # mots : lents et appuyés
RATE_SENTENCE = os.environ.get('ZH_RATE_SENTENCE', '-12%')
os.makedirs(os.path.join(OUT, 'w'), exist_ok=True)
os.makedirs(os.path.join(OUT, 's'), exist_ok=True)

jobs = {}  # texte -> (chemin relatif, vitesse)
with open(os.path.join(ROOT, 'scripts', 'hsk1_fr.tsv'), encoding='utf8') as f:
    for line in f:
        if line.strip():
            w = line.split('\t')[0]
            jobs[w] = (f'w/{w}.mp3', RATE_WORD)
dial = os.path.join(ROOT, 'src', 'data', 'dialogues.json')
if os.path.exists(dial):
    for d in json.load(open(dial, encoding='utf8')):
        for s in [d['q'], *d['a']]:
            h = hashlib.sha1(s['zh'].encode('utf8')).hexdigest()[:12]
            jobs.setdefault(s['zh'], (f's/{h}.mp3', RATE_SENTENCE))

def ok(p):
    return os.path.exists(p) and os.path.getsize(p) > 800

edge_failures = 0  # si Microsoft ne répond pas du tout, on passe directement à Google

async def one(text, rel, rate, sem, stats):
    global edge_failures
    p = os.path.join(OUT, rel)
    if ok(p):
        stats['cache'] += 1
        return
    last = None
    async with sem:
        for attempt in range(3):
            if edge_failures >= 12:
                break
            try:
                import edge_tts
                tmp = p + '.part'
                await edge_tts.Communicate(text, VOICE, rate=rate).save(tmp)
                os.replace(tmp, p)
                if ok(p):
                    stats['edge'] += 1
                    edge_failures = 0
                    return
            except Exception as e:
                last = e
                edge_failures += 1
                await asyncio.sleep(1 + attempt * 2)
        try:
            from gtts import gTTS
            await asyncio.to_thread(lambda: gTTS(text, lang='zh-CN', slow=(rate == RATE_WORD)).save(p))
            if ok(p):
                stats['gtts'] += 1
                return
        except Exception as e:
            last = e
        stats['fail'] += 1
        print('ÉCHEC', text, type(last).__name__, str(last)[:120], file=sys.stderr)

async def main():
    stats = {'cache': 0, 'edge': 0, 'gtts': 0, 'fail': 0}
    sem = asyncio.Semaphore(6)
    await asyncio.gather(*(one(t, rel, rate, sem, stats) for t, (rel, rate) in jobs.items()))
    index = {t: rel for t, (rel, _) in jobs.items() if ok(os.path.join(OUT, rel))}
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf8') as f:
        json.dump(index, f, ensure_ascii=False)
    words = sum(1 for r in index.values() if r.startswith('w/'))
    print(f"Voix {VOICE} — Audio : {len(index)}/{len(jobs)} fichiers ({words} mots, {len(index) - words} phrases) — {stats}")

asyncio.run(main())
