from pathlib import Path
import hashlib,json,urllib.request,urllib.parse,urllib.error,time,email.utils,datetime,base64
root=Path(__file__).resolve().parents[1]
pack=json.loads((root/'review/edge-extra-photos-4.4.json').read_text())
out=root/'review-extra';out.mkdir(exist_ok=True)
photos={};cards=[]
for i,a in enumerate(pack):
    if i:time.sleep(10)
    name=a['filename'].replace(' ','_')
    d=hashlib.md5(name.encode()).hexdigest()
    url='https://upload.wikimedia.org/wikipedia/commons/'+d[0]+'/'+d[:2]+'/'+urllib.parse.quote(name)
    req=urllib.request.Request(url,headers={'User-Agent':'EDGE editorial preview/4.4 (github.com/camachoborja-dot/Edge-opportunity-info)'})
    for attempt in range(2):
        try:
            response=urllib.request.urlopen(req,timeout=30);break
        except urllib.error.HTTPError as e:
            if e.code!=429 or attempt:raise
            retry=e.headers.get('Retry-After')
            try:delay=int(retry)
            except (ValueError,TypeError):
                delay=int((email.utils.parsedate_to_datetime(retry)-datetime.datetime.now(datetime.timezone.utc)).total_seconds())+1 if retry else 30
            delay=max(30,delay)
            if delay>90:raise RuntimeError('Source requests a longer cooldown; stop without bypassing.')
            time.sleep(delay)
    with response as r:
        if urllib.parse.urlparse(r.geturl()).hostname!='upload.wikimedia.org':raise RuntimeError('Unexpected host')
        mime=r.headers.get_content_type();b=r.read(13*1024*1024)
    if mime!='image/jpeg' or not b.startswith(b'\xff\xd8') or len(b)<1000 or len(b)>=13*1024*1024:raise RuntimeError('Invalid image')
    photos[a['id']]={k:v for k,v in a.items() if k!='card'}
    photos[a['id']]['image']='data:image/jpeg;base64,'+base64.b64encode(b).decode('ascii')
    cards.append(a['card'])
    print('PHOTO',a['id'],len(b),flush=True)
(out/'extra.json').write_text(json.dumps({'photos':photos,'cards':cards},ensure_ascii=False))
print('PASS',len(cards),'new pictured discoveries',flush=True)
