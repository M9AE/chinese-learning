"""Audit de la banque de dialogues par un LLM (lancé à la main depuis GitHub Actions).

Pour chaque dialogue, le modèle vérifie : grammaire et naturel du chinois, pertinence des réponses,
exactitude des traductions françaises et du pinyin. Le vocabulaire HSK 1 est déjà garanti par
scripts/build-dialogues.mjs ; l'audit porte sur la qualité de la langue.

Variables d'environnement :
  ANTHROPIC_API_KEY (ou OPENAI_API_KEY)
  AUDIT_MODEL  (défaut : claude-sonnet-5-5, ou gpt-5.4-mini avec OpenAI)
Sortie : audit-dialogues.md (rapport) et audit-dialogues.json
Usage : python scripts/audit-dialogues.py
"""
import json, os, sys, time, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIALOGUES = json.load(open(os.path.join(ROOT, 'src', 'data', 'dialogues.json'), encoding='utf8'))
ANTHROPIC = os.environ.get('ANTHROPIC_API_KEY', '').strip()
OPENAI = os.environ.get('OPENAI_API_KEY', '').strip()
PROVIDER = 'anthropic' if ANTHROPIC else 'openai' if OPENAI else None
MODEL = os.environ.get('AUDIT_MODEL') or ('claude-sonnet-5-5' if PROVIDER == 'anthropic' else 'gpt-5.4-mini')
BATCH = 20

SYSTEM = """You are a native Mandarin Chinese teacher and a French-Chinese translator reviewing a bank of short
question/answer dialogues for French-speaking HSK 1 beginners preparing a trip to China.
For each dialogue you receive the question and its possible answers, each with Chinese characters, pinyin and French translation.
Check strictly:
1. The Chinese is grammatical and natural (what a native speaker would actually say).
2. Each answer is an appropriate reply to the question.
3. The French translation is accurate and natural.
4. The pinyin matches the characters (tones, tone sandhi of 不/一 and neutral tones written either way are acceptable).
Do not comment on vocabulary level and do not suggest stylistic preferences when the sentence is already natural.
Reply with ONLY a JSON array, one object per dialogue, in the input order:
[{"id":"...","ok":true|false,"severity":"none|minor|major","problems":["short description in French"],"fix":"corrected line in the same format, or empty string"}]
"severity": "major" = wrong or unnatural Chinese, or wrong meaning; "minor" = translation nuance or small pinyin issue."""

def post(url, headers, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode('utf8'), headers=headers, method='POST')
    with urllib.request.urlopen(req, timeout=180) as r:
        return json.loads(r.read().decode('utf8'))

def ask(batch):
    payload = json.dumps([{
        'id': d['id'],
        'question': {'zh': d['q']['zh'], 'pinyin': d['q']['py'], 'fr': d['q']['fr']},
        'answers': [{'zh': a['zh'], 'pinyin': a['py'], 'fr': a['fr']} for a in d['a']],
    } for d in batch], ensure_ascii=False)
    if PROVIDER == 'anthropic':
        data = post('https://api.anthropic.com/v1/messages', {
            'content-type': 'application/json', 'x-api-key': ANTHROPIC, 'anthropic-version': '2023-06-01',
        }, {'model': MODEL, 'max_tokens': 16000, 'system': SYSTEM, 'messages': [{'role': 'user', 'content': payload}]})
        text = ''.join(c.get('text', '') for c in data.get('content', []) if c.get('type') == 'text')
    else:
        data = post('https://api.openai.com/v1/chat/completions', {
            'content-type': 'application/json', 'authorization': f'Bearer {OPENAI}',
        }, {'model': MODEL, 'messages': [{'role': 'system', 'content': SYSTEM}, {'role': 'user', 'content': payload}],
            'max_completion_tokens': 16000})
        text = data['choices'][0]['message']['content']
    a, b = text.find('['), text.rfind(']')
    return json.loads(text[a:b + 1])

def main():
    if not PROVIDER:
        sys.exit('Aucune clé : définis le secret ANTHROPIC_API_KEY ou OPENAI_API_KEY du dépôt.')
    results = {}
    for i in range(0, len(DIALOGUES), BATCH):
        batch = DIALOGUES[i:i + BATCH]
        for attempt in range(3):
            try:
                for r in ask(batch):
                    results[r.get('id')] = r
                break
            except (urllib.error.URLError, ValueError, KeyError) as e:
                print(f'Lot {i // BATCH + 1} : erreur {e}, nouvel essai…', file=sys.stderr)
                time.sleep(5 * (attempt + 1))
        print(f'{min(i + BATCH, len(DIALOGUES))}/{len(DIALOGUES)} dialogues vérifiés')
    by_id = {d['id']: d for d in DIALOGUES}
    flagged = [r for r in results.values() if not r.get('ok', True) and r.get('id') in by_id]
    flagged.sort(key=lambda r: (r.get('severity') != 'major', by_id[r['id']]['lesson']))
    lines = [f'# Audit des dialogues ({MODEL})', '',
             f'{len(results)} dialogues vérifiés sur {len(DIALOGUES)}, {len(flagged)} signalés '
             f"({sum(r.get('severity') == 'major' for r in flagged)} majeurs).", '']
    for r in flagged:
        d = by_id[r['id']]
        lines.append(f"## [{r.get('severity', '?')}] Leçon {d['lesson']} — {d['q']['zh']}")
        lines.append('Réponses : ' + ' / '.join(a['zh'] for a in d['a']))
        for p in r.get('problems', []):
            lines.append(f'- {p}')
        if r.get('fix'):
            lines.append(f"\n  Proposition : `{r['fix']}`")
        lines.append('')
    open(os.path.join(ROOT, 'audit-dialogues.md'), 'w', encoding='utf8').write('\n'.join(lines))
    json.dump(list(results.values()), open(os.path.join(ROOT, 'audit-dialogues.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    print('\n'.join(lines[:3]))

main()
