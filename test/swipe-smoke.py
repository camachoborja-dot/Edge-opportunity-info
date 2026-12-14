"""Mobile swipe UI, actual app with mocked /api/feed. No secrets or deployments."""
import asyncio, contextlib, functools, http.server, os, pathlib, shutil, threading
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright
root=pathlib.Path(__file__).resolve().parents[1]
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'public')))
threading.Thread(target=server.serve_forever,daemon=True).start(); origin=f'http://localhost:{server.server_port}'
def item(id,title,scope,cityids,category):
    return {'id':id,'title':title,'category':category,'signal':'TEST','description':'Fixture de prueba, no oferta real','value':'Test','source':'Mock','url':'https://example.com/','geo':{'scope':scope,'country':'MX' if scope!='global' else None,'cityIds':cityids}}
async def run():
    async with async_playwright() as pw:
        exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome')
        browser=await pw.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox'])
        ctx=await browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,geolocation={'latitude':19.4326,'longitude':-99.1332,'accuracy':50},permissions=['geolocation'])
        errors=[];requests=[];wide=False
        async def route(r):
            u=urlparse(r.request.url)
            if u.netloc!=urlparse(origin).netloc:return await r.abort()
            if u.path!='/api/feed':
                f={'/':('index.html','text/html; charset=utf-8'),'/edge-geo.js':('edge-geo.js','text/javascript'),'/edge-content.js':('edge-content.js','text/javascript')}.get(u.path)
                if not f:return await r.fulfill(status=404,body='Not found')
                return await r.fulfill(body=(root/'public'/f[0]).read_bytes(),content_type=f[1])
            q=parse_qs(u.query);requests.append(q);assert set(q)<= {'city','country'}
            city=q.get('city',[None])[0]
            rows=[item('cdmx','Local CDMX','local',['mx-cdmx'],'Career'),item('gdl','Local Guadalajara','local',['mx-guadalajara'],'Career'),item('mx','Oferta nacional','national',[],'Markets'),item('global','Tendencia global','global',[],'Trends')]
            if wide: rows=[item('fixture-'+str(i),'Test offer '+str(i),'national',[],'Shopping') for i in range(14)] + [dict(item('demo-rejected','Fake example','national',[],'Shopping'),demo=True),dict(item('expired','Expired offer','national',[],'Shopping'),validUntil='2000-01-01')]
            if city: rows=[x for x in rows if x['geo']['scope']!='local' or city in x['geo']['cityIds']]
            return await r.fulfill(json={'location':{'country':'MX','city':city},'items':rows,'statuses':[],'fetchedAt':'2026-12-13T00:00:00Z'})
        await ctx.route('**/*',route);p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
        await p.add_init_script("""window.geoCalls=0;const g=navigator.geolocation;const original=g.getCurrentPosition.bind(g);g.getCurrentPosition=(...a)=>{window.geoCalls++;return original(...a)};""")
        await p.goto(origin);await p.locator('.slide').first.wait_for();await p.locator('#liveMode').click();assert await p.locator('.slide').count()==4;assert await p.evaluate('window.geoCalls')==0;assert requests[-1]=={'country':['MX']}
        # A native touch drag must move exactly one snap page.
        c=await ctx.new_cdp_session(p);r=await p.locator('#feed').bounding_box();x=r['x']+r['width']*.45;y0=r['y']+r['height']*.72;y1=r['y']+r['height']*.16
        await c.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y0}]})
        for i in range(1,13):
            await c.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y0+(y1-y0)*i/12}]});await p.wait_for_timeout(22)
        await c.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});await p.wait_for_function("document.querySelector('#counter').textContent==='2 / 4'");print('PASS 1: native touch snap')
        await p.locator('.slide').nth(1).locator('[data-detail]').click();await p.locator('[data-action=toggle-save]').click();await p.locator('[data-action=close]').click();await p.locator('#nav [data-nav=saved]').click();assert await p.locator('.listrow').count()==1;print('PASS 2: details and collection')
        await p.locator('#nav [data-nav=explore]').click();await p.locator('#search').fill('Guadalajara');assert await p.locator('#results .listrow').count()==1;await p.locator('#results .listrow').first.click();assert await p.locator('#feed').count()==1;print('PASS 3: search and jump')
        wide=True;await p.locator('#liveMode').click();await p.evaluate('refresh()');await p.wait_for_function("document.querySelectorAll('.slide').length===14");await p.locator('#offersMode').click();assert await p.locator('.slide').count()==14;assert 'Fake example' not in await p.locator('#feed').inner_text();assert 'Expired offer' not in await p.locator('#feed').inner_text();await p.locator('#feed').evaluate('(el)=>el.scrollTop=el.scrollHeight');await p.wait_for_function("document.querySelector('#counter').textContent==='14 / 14'");print('PASS 4: real-only feed excludes fabricated and expired fixtures');wide=False
        await p.locator('#liveMode').click();await p.locator('#locationButton').click();await p.locator('[data-action=gps]').click();await p.wait_for_function("document.querySelector('#citySelect').value==='mx-cdmx'");assert await p.evaluate('window.geoCalls')==1;assert requests[-1]=={'country':['MX']};await p.locator('[data-action=apply-city]').click();await p.wait_for_function("document.querySelectorAll('.slide').length===3");assert requests[-1]=={'country':['MX'],'city':['mx-cdmx']};assert 'Local Guadalajara' not in await p.locator('#feed').inner_text();print('PASS 5: GPS confirmation and city filtering')
        await p.locator('[data-action=filters]').click();await p.locator('#scopeSelect').select_option('global');await p.locator('[data-action=apply-filters]').click();assert await p.locator('.slide').count()==1;print('PASS 6: scope filters')
        await p.locator('#nav [data-nav=sources]').click();assert await p.locator('.listrow').count()==81
        await p.locator('#nav [data-nav=radar]').click();await p.locator('#radarForm input').fill('Local');await p.locator('#radarForm button').click();assert await p.locator('[data-remove]').count()==1;print('PASS 7: catalog and radar')
        # Horizontal decisions are independent of vertical navigation.
        wide=True;await p.locator('#nav [data-nav=discover]').click();await p.locator('#locationButton').click();await p.locator('[data-action=reset-city]').click();await p.locator('#offersMode').click()
        await p.wait_for_function("document.querySelector('#counter').textContent==='1 / 14'")
        first=await p.locator('.slide').first.locator('[data-save]').get_attribute('data-save')
        second=await p.locator('.slide').nth(1).locator('[data-save]').get_attribute('data-save')
        async def horizontal(direction):
            r=await p.locator('#feed').bounding_box();y=r['y']+r['height']*.27
            x0=r['x']+r['width']*(.25 if direction=='right' else .75);x1=r['x']+r['width']*(.75 if direction=='right' else .25)
            await c.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x0,'y':y}]})
            for i in range(1,11):
                await c.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x0+(x1-x0)*i/10,'y':y}]});await p.wait_for_timeout(20)
            await c.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        await horizontal('right')
        await p.wait_for_function("document.querySelector('#counter').textContent==='2 / 14'")
        assert first in await p.evaluate("JSON.parse(localStorage.getItem('edge.saved')).map(x=>x.id)")
        assert second not in await p.evaluate("JSON.parse(localStorage.getItem('edge.saved')).map(x=>x.id)")
        print('PASS 8: native swipe right saves and advances')
        await horizontal('left')
        await p.wait_for_function("document.querySelectorAll('.slide').length===13")
        assert second in await p.evaluate("JSON.parse(localStorage.getItem('edge.dismissed.v1'))")
        assert await p.locator('[data-save="'+second+'"]').count()==0
        assert second not in await p.evaluate("JSON.parse(localStorage.getItem('edge.saved')).map(x=>x.id)")
        print('PASS 9: native swipe left dismisses without saving')
        await p.locator('#nav [data-nav=saved]').click();assert await p.locator('.listrow').count()==2
        await p.reload();await p.locator('#offersMode').click();await p.wait_for_function("document.querySelectorAll('.slide').length===13")
        await p.locator('[data-action=filters]').click();await p.locator('[data-action=restore-dismissed]').click()
        await p.wait_for_function("document.querySelectorAll('.slide').length===14")
        assert await p.evaluate("localStorage.getItem('edge.dismissed.v1')===null")
        print('PASS 10: persistence and restoration of dismissed opportunities')
        # Down opens the current detail instead of moving to the previous card.
        async def vertical(direction):
            r=await p.locator('#feed').bounding_box();x=r['x']+r['width']*.45
            y0=r['y']+r['height']*(.23 if direction=='down' else .72)
            y1=r['y']+r['height']*(.70 if direction=='down' else .16)
            await c.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y0}]})
            for i in range(1,13):
                await c.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y0+(y1-y0)*i/12}]});await p.wait_for_timeout(20)
            await c.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        await vertical('up');await p.wait_for_function("document.querySelector('#counter').textContent==='2 / 14'")
        expected=await p.locator('.slide').nth(1).locator('h2').inner_text()
        before=await p.evaluate("localStorage.getItem('edge.saved')")
        await vertical('down');await p.locator('#sheet[open]').wait_for()
        assert await p.locator('#sheet .detailtitle').inner_text()==expected
        assert await p.locator('#counter').inner_text()=='2 / 14'
        assert await p.evaluate("localStorage.getItem('edge.saved')")==before
        assert await p.evaluate("localStorage.getItem('edge.dismissed.v1')===null")
        await p.locator('#sheet [data-action=close]').click()
        assert await p.locator('#counter').inner_text()=='2 / 14'
        print('PASS 11: native swipe down opens current detail without saving, dismissing or returning to previous card')
        await p.locator('[data-action=detail-current]').click();await p.locator('#sheet[open]').wait_for()
        assert await p.locator('#sheet .detailtitle').inner_text()==expected
        await p.locator('#sheet [data-action=close]').click()
        await vertical('up');await p.wait_for_function("document.querySelector('#counter').textContent==='3 / 14'")
        print('PASS 12: detail button and continued upward discovery')
        await p.set_viewport_size({'width':360,'height':640});assert await p.evaluate('document.documentElement.scrollWidth')<=360;assert not errors,errors;print('12 mobile swipe scenarios passed; no JS errors')
        await browser.close()
try:asyncio.run(run())
finally:server.shutdown();server.server_close()
