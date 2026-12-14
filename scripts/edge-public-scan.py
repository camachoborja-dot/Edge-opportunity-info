#!/usr/bin/env python3
"""Fetch an explicit registry of public primary pages and retain auditable evidence.

This is an evidence collector, not an offer verifier or a publisher. HTML date and
price mentions are leads; only schema.org Event fields get structured candidates.
No login, browser impersonation, paywall bypass, private data or automatic writes.
"""
import argparse
import concurrent.futures
import datetime as dt
import hashlib
import html
from html.parser import HTMLParser
import ipaddress
import json
from pathlib import Path
import re
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser

AGENT = 'EDGE-Research/1.0 (+https://github.com/camachoborja-dot/Edge-opportunity-info)'
MAX_BYTES = 3_000_000
_locks, _robots, _last, _guard = {}, {}, {}, threading.Lock()

def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')

def safe_url(url):
    p = urllib.parse.urlsplit(url)
    if p.scheme != 'https' or not p.hostname or p.username or p.password:
        raise ValueError('Only public HTTPS pages without credentials are accepted')
    if p.port not in (None,443):
        raise ValueError('Only HTTPS port 443 is accepted')
    try:
        addr = ipaddress.ip_address(p.hostname)
        if not addr.is_global:
            raise ValueError('Non-public IP is not accepted')
    except ValueError as e:
        if str(e) == 'Non-public IP is not accepted': raise
    if p.hostname.lower() in ('localhost','localhost.localdomain') or p.hostname.endswith(('.local','.internal')):
        raise ValueError('Non-public hostname is not accepted')
    # A configured platform proxy resolves public hosts itself; local DNS may be
    # intentionally unavailable there. Retain its routing and access controls.
    if not urllib.request.getproxies().get('https'):
        for record in socket.getaddrinfo(p.hostname, 443, type=socket.SOCK_STREAM):
            if not ipaddress.ip_address(record[4][0]).is_global:
                raise ValueError('Non-public destination is not accepted')
    return p

class SafeRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        safe_url(newurl)
        # Do not follow a site's redirect to a login or unrelated external origin.
        a, b = urllib.parse.urlsplit(req.full_url), urllib.parse.urlsplit(newurl)
        if a.hostname.removeprefix('www.') != b.hostname.removeprefix('www.'):
            raise ValueError('Cross-origin redirect requires explicit source review')
        return super().redirect_request(req, fp, code, msg, headers, newurl)

def fetch_bytes(url, timeout=18, max_bytes=MAX_BYTES):
    safe_url(url)
    request = urllib.request.Request(url, headers={'User-Agent':AGENT,'Accept':'text/html,application/ld+json,application/json,application/xml,text/xml;q=0.9,*/*;q=0.1'})
    with urllib.request.build_opener(SafeRedirect).open(request, timeout=timeout) as r:
        payload = r.read(max_bytes+1)
        if len(payload)>max_bytes:
            raise ValueError('Response exceeds permitted size')
        return payload, r.status, {k.lower():v for k,v in r.headers.items()}, r.url

class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.text, self.title, self.links, self.meta, self.jsonld = [], [], [], {}, []
        self.hidden, self.in_title, self.ld, self.ld_buffer = 0, False, False, []
    def handle_starttag(self, tag, attrs):
        a=dict(attrs)
        if tag in ('script','style','noscript'):
            self.hidden += 1
            if tag=='script' and a.get('type','').lower()=='application/ld+json': self.ld=True;self.ld_buffer=[]
        if tag=='title':self.in_title=True
        if tag=='meta' and a.get('content'):
            self.meta[a.get('property') or a.get('name') or 'unknown'] = a['content']
        if tag=='a' and a.get('href'):self.links.append(a['href'])
        if tag=='link' and a.get('rel')=='canonical':self.meta['canonical']=a.get('href','')
        if tag in ('p','li','div','section','h1','h2','h3','h4','tr','br'):self.text.append('\n')
    def handle_endtag(self, tag):
        if tag in ('script','style','noscript'):
            if tag=='script' and self.ld:
                try:self.jsonld.append(json.loads(''.join(self.ld_buffer)))
                except (ValueError,TypeError):pass
                self.ld=False
            self.hidden=max(0,self.hidden-1)
        if tag=='title':self.in_title=False
        if tag in ('p','li','div','section','h1','h2','h3','h4','tr'):self.text.append('\n')
    def handle_data(self, data):
        if self.ld:self.ld_buffer.append(data)
        if self.in_title:self.title.append(data)
        if not self.hidden:self.text.append(data)

def flatten_jsonld(value):
    if isinstance(value,list):
        for v in value:yield from flatten_jsonld(v)
    elif isinstance(value,dict):
        yield value
        for key in ('@graph','itemListElement','item','subEvent'):
            if key in value:yield from flatten_jsonld(value[key])

def extract_html(raw, url):
    parser=PageParser();parser.feed(raw)
    lines=[' '.join(s.split()) for s in ''.join(parser.text).splitlines()]
    # Repeated labels may belong to different events or price tiers. Preserve
    # order and repetitions in evidence; deduplication belongs to normalization.
    lines=[x for x in lines if x]
    text='\n'.join(lines)
    marker=re.compile(r'20\d{2}|\$|MXN|USD|descuento|vigencia|reserv[a-z]*|inscrip|preventa|hasta|agotad|cancelad|entrada libre',re.I)
    matching=[s for s in lines if marker.search(s)]
    evidence=[s[:1200] for s in matching][:120]
    events=[]
    for value in parser.jsonld:
        for item in flatten_jsonld(value):
            kinds=item.get('@type',[]);kinds=[kinds] if isinstance(kinds,str) else kinds
            if not any(k=='Event' or str(k).endswith('Event') for k in kinds):continue
            if not item.get('startDate'):continue
            events.append({k:item[k] for k in ('@type','name','startDate','endDate','eventStatus','eventAttendanceMode','location','offers','url','image','description') if k in item})
    links=list(dict.fromkeys(urllib.parse.urljoin(url,x) for x in parser.links if x and not x.startswith(('javascript:','mailto:','tel:','#'))))
    p=urllib.parse.urlsplit(url)
    eligible_links=[x for x in links if urllib.parse.urlsplit(x).scheme=='https' and urllib.parse.urlsplit(x).hostname==p.hostname]
    links=eligible_links[:160]
    return {'title':' '.join(''.join(parser.title).split()),'canonicalUrl':urllib.parse.urljoin(url,parser.meta.get('canonical',url)),
            'description':parser.meta.get('description') or parser.meta.get('og:description'),
            'sourceImageUrl':parser.meta.get('og:image'),'imageRights':'not_reviewed',
            'evidenceText':text,'dateAndPriceMentions':evidence,'structuredEvents':events,'discoveredLinks':links,
            'truncated':{'dateAndPriceMentions':len(matching)>120 or any(len(s)>1200 for s in matching[:120]),'discoveredLinks':len(eligible_links)>160},
            'totalMentions':len(matching),'totalDiscoveredLinks':len(eligible_links)}

def host_lock(host):
    with _guard:
        return _locks.setdefault(host,threading.Lock())

def robots_rule(url):
    p=urllib.parse.urlsplit(url);origin=p.scheme+'://'+p.netloc
    if origin not in _robots:
        robots_url=origin+'/robots.txt'
        try:
            payload,status,headers,final=fetch_bytes(robots_url,max_bytes=300_000)
            robot=urllib.robotparser.RobotFileParser();robot.set_url(robots_url);robot.parse(payload.decode('utf-8','replace').splitlines())
            _robots[origin]=(robot,'read',None)
        except urllib.error.HTTPError as e:
            _robots[origin]=(None,'not_found' if e.code==404 else 'unavailable',e.code)
        except Exception as e:
            _robots[origin]=(None,'unavailable',str(e)[:200])
        finally:
            _last[p.hostname]=time.monotonic()
    robot,state,error=_robots[origin]
    allowed=robot.can_fetch(AGENT,url) if robot else state=='not_found'
    delay=(robot.crawl_delay(AGENT) or robot.crawl_delay('*') or 1) if robot else 1
    return {'status':state,'allowed':allowed,'crawlDelay':max(1,delay),'error':error}

def scan_one(source,output):
    url=source['url'];key=source['id'];result={'id':key,'source':source.get('name',key),'url':url,'checkedAt':now_iso(),'method':'direct_public_http','status':'pending','fetched':False,'offersPublished':0}
    if not re.fullmatch(r'[a-z0-9][a-z0-9_-]{0,99}',key):
        result.update(status='invalid_source_id',method='not_fetched');return result
    if source.get('adapter','public_html_evidence')!='public_html_evidence':
        result.update(status='separate_adapter_required',method='not_fetched',adapter=source['adapter']);return result
    if source.get('access')=='indexed_research_only':
        result.update(status='manual_only',method='not_fetched',error=source.get('accessNote','Manual source review required'));return result
    try:
        p=safe_url(url)
        with host_lock(p.hostname):
            rule=robots_rule(url);result['robots']=rule
            if not rule['allowed']:
                result['status']='robots_disallowed' if rule['status']=='read' else 'robots_unavailable';return result
            if rule['crawlDelay']>60:
                result['status']='crawl_delay_exceeds_run_budget';return result
            wait=max(0,rule['crawlDelay']-(time.monotonic()-_last.get(p.hostname,0)))
            if wait:time.sleep(wait)
            try:payload,status,headers,final=fetch_bytes(url)
            finally:_last[p.hostname]=time.monotonic()
        result.update(fetched=True,httpStatus=status,finalUrl=final,bytes=len(payload),sha256=hashlib.sha256(payload).hexdigest(),contentType=headers.get('content-type',''))
        if 'html' not in result['contentType'].lower():
            result['status']='unsupported_format';return result
        charset=re.search(r'charset=([^;\s]+)',result['contentType'],re.I)
        raw=payload.decode(charset.group(1) if charset else 'utf-8',errors='replace')
        signals=extract_html(raw,final)
        if ('captcha' in signals['title'].lower() or 'access denied' in signals['title'].lower()):
            result['status']='access_restricted';return result
        result.update(signals);result['status']='extracted' if signals['dateAndPriceMentions'] or signals['structuredEvents'] else 'no_dated_evidence'
        # Retain original bytes and extracted text for a reviewer. Never execute it.
        (output/'raw').mkdir(parents=True,exist_ok=True)
        (output/'raw'/(key+'.html')).write_bytes(payload)
        (output/'text').mkdir(parents=True,exist_ok=True)
        (output/'text'/(key+'.txt')).write_text(signals['evidenceText'],encoding='utf-8')
        result.pop('evidenceText')
    except urllib.error.HTTPError as e:
        result.update(status='access_restricted' if e.code in (401,403,429) else 'http_error',httpStatus=e.code,error=str(e))
    except Exception as e:
        result.update(status='fetch_error',error=str(e)[:350])
    return result

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--registry',required=True);ap.add_argument('--output',required=True)
    ap.add_argument('--max-pages',type=int,default=80);ap.add_argument('--workers',type=int,default=4)
    ap.add_argument('--offset',type=int,default=0,help='Rotate the registry before applying the page budget')
    args=ap.parse_args()
    registry=json.loads(Path(args.registry).read_text());sources=registry.get('sources',registry) if isinstance(registry,dict) else registry
    if not 1<=args.max_pages<=80:ap.error('--max-pages must be 1–80')
    if not 1<=args.workers<=4:ap.error('--workers must be1–4')
    if args.offset<0:ap.error('--offset must be non-negative')
    if len({s['id'] for s in sources})!=len(sources):ap.error('Duplicate source IDs')
    output=Path(args.output);output.mkdir(parents=True,exist_ok=True)
    started=now_iso();results=[]
    offset=args.offset%len(sources) if sources else 0
    rotated=sources[offset:]+sources[:offset]
    selected=rotated[:args.max_pages];deferred=rotated[args.max_pages:]
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        jobs={pool.submit(scan_one,s,output):s for s in selected}
        for future in concurrent.futures.as_completed(jobs):
            r=future.result();results.append(r)
            print(json.dumps({'id':r['id'],'status':r['status'],'events':len(r.get('structuredEvents',[]))},ensure_ascii=False),flush=True)
    results.sort(key=lambda r:r['id'])
    summary={'startedAt':started,'completedAt':now_iso(),'userTimezone':'America/Mexico_City','registryCount':len(sources),'offset':offset,'deferredSourceIds':[s['id'] for s in deferred],'attempted':len(results),'pagesFetched':sum(r['fetched'] for r in results),'statusCounts':{s:sum(r['status']==s for r in results) for s in sorted({r['status'] for r in results})},'structuredEventRecords':sum(len(r.get('structuredEvents',[])) for r in results),'offersPublished':0,'notice':'Date/price mentions are unverified extraction leads. No automatic publication or inventory check. Blocking and unavailable sources remain explicit.'}
    (output/'scan.json').write_text(json.dumps({'summary':summary,'pages':results},ensure_ascii=False,indent=2))
    print(json.dumps(summary,ensure_ascii=False),flush=True)

if __name__=='__main__':main()
