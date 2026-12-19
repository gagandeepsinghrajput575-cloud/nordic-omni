import json, ssl, time, urllib.request
from pathlib import Path

BASE = 'https://34.53.211.94.sslip.io'
SLUG = 'toemrer-snedker-bjarne-kirkegaard'
CTX = ssl._create_unverified_context()
OUT = Path('/Users/gaganrajput11/the final form/.zenith/missions/agency-demo-pipeline-hardening/evidence/VAL-LIVE-001')
OUT.mkdir(parents=True, exist_ok=True)

def post(path, body, headers=None):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(),
                                 headers={'content-type': 'application/json', **(headers or {})}, method='POST')
    with urllib.request.urlopen(req, context=CTX, timeout=90) as r:
        return r.status, dict(r.headers), json.loads(r.read() or b'{}')

status, _, session = post('/api/showcases/prospect-session', {'slug': SLUG, 'language': 'da'})
token = session['token']
print('session', status, 'token len', len(token))
hdr = {'x-prospect-token': token}
status, _, lead = post('/api/showcases/receptionist-message', {'slug': SLUG, 'language': 'da', 'answers': []}, hdr)
lead_id = lead['leadId']
print('lead', status, lead_id)

questions = [
    'Hvilke slags opgaver løser I? Jeg skal have ny terrasse og måske indbygningsskabe.',
    'Dækker I også Frederiksberg og Hvidovre, eller kun Valby?',
    'Hvornår har I åbent i hverdagen?',
    'Hvad koster en ny terrasse cirka?',
    'Hvordan kan jeg kontakte jer - telefon og mail?',
]
records = []
for q in questions:
    t0 = time.time()
    status, headers, data = post('/api/showcases/receptionist-message',
                                 {'slug': SLUG, 'language': 'da', 'answers': [], 'leadId': lead_id, 'message': q}, hdr)
    records.append({'question': q, 'status': status, 'seconds': round(time.time() - t0, 1),
                    'reply': data.get('reply'), 'degraded': data.get('degraded'),
                    'delivery': headers.get('X-Receptionist-Response')})
    print(status, records[-1]['seconds'], headers.get('X-Receptionist-Response'), 'degraded' if data.get('degraded') else '',
          '\n Q:', q, '\n A:', data.get('reply'), '\n')
(OUT / 'receptionist-qa.json').write_text(json.dumps({'slug': SLUG, 'leadId': lead_id,
    'tenant': '0ccb64b7-a37f-4a9d-a671-0fe58ba9a56f', 'records': records}, ensure_ascii=False, indent=2))
