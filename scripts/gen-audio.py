"""Génère la prononciation de chaque mot HSK en MP3 (public/audio/<mot>.mp3).

Lancé par GitHub Actions avant le build : l'appli embarque ainsi ses sons et ne dépend
plus du moteur de synthèse vocale du téléphone (fonctionne hors ligne, en Chine aussi).
Voix : Microsoft Edge neural (zh-CN-XiaoxiaoNeural), repli sur Google (gTTS).
Les fichiers existants sont conservés (cache), seuls les manquants sont générés.
Usage : python scripts/gen-audio.py
"""
import asyncio, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'audio')
VOICE = 'zh-CN-XiaoxiaoNeural'
os.makedirs(OUT, exist_ok=True)

words = []
with open(os.path.join(ROOT, 'scripts', 'hsk1_fr.tsv'), encoding='utf8') as f:
    for line in f:
        if line.strip():
            words.append(line.split('\t')[0])
words = list(dict.fromkeys(words))

def path(w):
    return os.path.join(OUT, w + '.mp3')

def ok(p):
    return os.path.exists(p) and os.path.getsize(p) > 800

async def edge(w):
    import edge_tts
    tmp = path(w) + '.part'
    await edge_tts.Communicate(w, VOICE, rate='-10%').save(tmp)
    os.replace(tmp, path(w))

def gtts(w):
    from gtts import gTTS
    gTTS(w, lang='zh-CN').save(path(w))

edge_failures = 0  # si Microsoft ne répond pas du tout, on passe directement à Google

async def one(w, sem, stats):
    global edge_failures
    if ok(path(w)):
        stats['cache'] += 1
        return
    last = None
    async with sem:
        for attempt in range(3):
            if edge_failures >= 12:
                break
            try:
                await edge(w)
                if ok(path(w)):
                    stats['edge'] += 1
                    edge_failures = 0
                    return
            except Exception as e:
                last = e
                edge_failures += 1
                await asyncio.sleep(1 + attempt * 2)
        try:
            await asyncio.to_thread(gtts, w)
            if ok(path(w)):
                stats['gtts'] += 1
                return
        except Exception as e:
            last = e
        stats['fail'] += 1
        print('ÉCHEC', w, type(last).__name__, str(last)[:120], file=sys.stderr)

async def main():
    stats = {'cache': 0, 'edge': 0, 'gtts': 0, 'fail': 0}
    sem = asyncio.Semaphore(6)
    await asyncio.gather(*(one(w, sem, stats) for w in words))
    have = sorted(w for w in words if ok(path(w)))
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf8') as f:
        json.dump(have, f, ensure_ascii=False)
    print(f"Audio : {len(have)}/{len(words)} mots — {stats}")

asyncio.run(main())
