import json, math, sys, threading, http.server, functools, urllib.parse, os, time, re
from playwright.sync_api import sync_playwright
import pathlib; HERE=pathlib.Path(__file__).resolve().parent; ROOT=str(HERE.parent.parent); S=sys.argv[1] if len(sys.argv)>1 else str(HERE/'out'); os.makedirs(S, exist_ok=True)
# Map-tile fixtures for the synthetic city: unpacked next to this script on first use.
VT=str(HERE/'vt')
if not os.path.isdir(VT):
    import tarfile
    with tarfile.open(HERE/'vt-fixtures.tar.gz') as tar:
        try: tar.extractall(HERE, filter='data')
        except TypeError: tar.extractall(HERE)  # Python before 3.12 has no filter
stub=open(ROOT+'/tests/maplibre-stub.js').read()
lat0,lon0=32.08,34.78
def hill(lat,lon): return 10
Handler=functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
Handler.log_message=lambda *a: None
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8766),Handler); threading.Thread(target=srv.serve_forever,daemon=True).start()
# City-wide scan fixtures: the synthetic track (with its outline) and two stadiums.
import importlib.util, subprocess
_scan=json.loads(subprocess.check_output(['node','-e',"""
import('__ROOT__/tests/synthetic-city.mjs').then(({syntheticOverpass}) => {
  const ds = syntheticOverpass();
  const tw = ds.elements.find((el) => el.type === 'way' && el.tags?.leisure === 'track' && el.geometry);
  const sn = ds.elements.find((el) => el.type === 'node' && el.tags?.leisure === 'stadium');
  const c = [tw.geometry.reduce((a, p) => a + p.lat, 0) / tw.geometry.length, tw.geometry.reduce((a, p) => a + p.lon, 0) / tw.geometry.length];
  const track = { type: 'track', osm_type: 'way', osm_id: 777, lat: String(c[0]), lon: String(c[1]), namedetails: {}, extratags: { sport: 'running' } };
  console.log(JSON.stringify({ SCAN: { stadium: [
    { type: 'stadium', osm_type: 'node', osm_id: sn.id, lat: String(sn.lat), lon: String(sn.lon), namedetails: { name: sn.tags.name, 'name:en': sn.tags.name }, extratags: { sport: 'athletics' } },
    { type: 'stadium', osm_type: 'way', osm_id: 501, lat: '32.081', lon: '34.812', namedetails: { name: 'אצטדיון האתלטיקה הנהר', 'name:en': 'Riverside Athletics Stadium' }, extratags: { sport: 'athletics' } }, { type: 'stadium', osm_type: 'way', osm_id: 503, lat: '32.06', lon: '34.79', namedetails: { name: 'Football Ground' }, extratags: {} } ],
    'running track': [track] }, LOOKUP: [{ ...track, geojson: { type: 'Polygon', coordinates: [tw.geometry.map((p) => [p.lon, p.lat])] } }] }));
});""".replace('__ROOT__', ROOT)]).decode())
SCAN=_scan['SCAN']; SCAN_LOOKUP=_scan['LOOKUP']
SEARCH_ASKED={}; DIRECT_ASKED={}
def route(r):
    u=r.request.url
    if 'maplibre-gl.js' in u: return r.fulfill(body=stub, content_type='application/javascript')
    if 'maplibre-gl.css' in u or 'fonts.g' in u: return r.fulfill(body='', content_type='text/css')
    if 'tiles.openfreemap.org/styles/' in u: return r.fulfill(body=json.dumps({'version':8,'sources':{},'layers':[],'sprite':'https://tiles.openfreemap.org/sprites/t/ofm','glyphs':'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'}), content_type='application/json')
    if 'tiles.openfreemap.org/sprites/' in u: return r.fulfill(body='{}', content_type='application/json')
    if u=='https://tiles.openfreemap.org/planet': return r.fulfill(body=json.dumps({'tiles':['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf']}), content_type='application/json')
    if u.endswith('.pbf'):
        z,x,y=u.split('/')[-3:]; f=f'{VT}/{x}_{y[:-4]}.pbf'
        if os.path.exists(f): return r.fulfill(body=open(f,'rb').read(), content_type='application/x-protobuf')
        return r.fulfill(status=404, body='')
    if 'open-meteo' in u:
        q=urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
        n=len(q['latitude'][0].split(','))
        return r.fulfill(body=json.dumps({'elevation':[10]*n}), content_type='application/json')
    # Nominatim and the search box: at the public servers, or through our proxy.
    nomi=re.search(r'(?:nominatim\.openstreetmap\.org|workers\.dev/nominatim)/(\w+)', u); nomi=nomi.group(1) if nomi else ''
    if nomi=='lookup':
        ids=urllib.parse.parse_qs(urllib.parse.urlparse(u).query).get('osm_ids',[''])[0]
        return r.fulfill(body=json.dumps(SCAN_LOOKUP if 'W777' in ids else []), content_type='application/json')
    if nomi=='search' and 'zzfail' in u:
        # The plain look-up of exactly what was typed.
        return r.fulfill(body=json.dumps([{'display_name':'Zz Place, Testville','lat':str(lat0+0.004),'lon':str(lon0+0.004)}]), content_type='application/json')
    if nomi=='search' and 'viewbox' in u:
        q=urllib.parse.unquote(urllib.parse.parse_qs(urllib.parse.urlparse(u).query)['q'][0])
        if q in SCAN: return r.fulfill(body=json.dumps(SCAN[q]), content_type='application/json')
        hits={'Central Stadium':[{'name':'Central Stadium','class':'leisure','type':'stadium','osm_type':'way','osm_id':1,'extratags':{'sport':'athletics','website':'https://example.org/central-stadium','opening_hours':'Mo-Su 06:00-22:00','fee':'no'}}],
              'Central Park':[{'name':'Central Park','class':'leisure','type':'park','osm_type':'relation','osm_id':2,'extratags':{'wikipedia':'en:Central Park (Testville)'}}]}
        return r.fulfill(body=json.dumps(hits.get(q,[])), content_type='application/json')
    if nomi=='reverse': return r.fulfill(body=json.dumps({'error':'none'}), content_type='application/json')
    if 'photon.komoot.io' in u or 'workers.dev/search' in u:
        # For the SEARCH step: a search the service refuses (the one it never answers is in INIT).
        # Our proxy and the search service itself are told apart: the app asks the service when the proxy fails.
        asked=DIRECT_ASKED if 'photon.komoot.io' in u else SEARCH_ASKED
        if 'zzfail' in u: asked['zzfail']=asked.get('zzfail',0)+1; return r.fulfill(status=502, body=json.dumps({'error':'upstream 521'}), content_type='application/json')
        # A search our proxy answered from its stand-by service (Geoapify): the answer says so.
        if 'zzgeo' in u: return r.fulfill(body=json.dumps({'provider':'geoapify','features':[{'type':'Feature','geometry':{'type':'Point','coordinates':[lon0+0.02,lat0+0.02]},'properties':{'name':'Zzgeo Street','osm_key':'highway','osm_value':'residential','type':'street','city':'Testville'}}]}), content_type='application/json')
        # Both ways down while a city of the app's own list is typed (SEARCH step: "Lisb", "Zerm").
        if re.search(r'[?&]q=(Lisb|Zerm)', u): return r.fulfill(status=502, body=json.dumps({'error':'upstream 521'}), content_type='application/json')
        # A search our proxy cannot answer and the service itself can.
        if 'zzdirect' in u:
            asked['zzdirect']=asked.get('zzdirect',0)+1
            if asked is SEARCH_ASKED: return r.fulfill(status=502, body=json.dumps({'error':'upstream 521'}), content_type='application/json')
            return r.fulfill(body=json.dumps({'features':[{'type':'Feature','geometry':{'type':'Point','coordinates':[lon0+0.02,lat0+0.02]},'properties':{'name':'Zzdirect Town','osm_key':'place','osm_value':'town','country':'Testland'}}]}), content_type='application/json')
        # A search turned away once and answered when asked again (what the public service does to one request in seven).
        if 'zzonce' in u:
            SEARCH_ASKED['zzonce']=SEARCH_ASKED.get('zzonce',0)+1
            if SEARCH_ASKED['zzonce']==1: return r.fulfill(status=502, body=json.dumps({'error':'upstream 521'}), content_type='application/json')
            return r.fulfill(body=json.dumps({'features':[{'type':'Feature','geometry':{'type':'Point','coordinates':[lon0+0.01,lat0+0.01]},'properties':{'name':'Zzonce Town','osm_key':'place','osm_value':'town','country':'Testland'}},{'type':'Feature','geometry':{'type':'Point','coordinates':[lon0+0.02,lat0+0.01]},'properties':{'name':'Zzonce Street','osm_key':'highway','osm_value':'residential','city':'Zzonce Town','country':'Testland'}}]}), content_type='application/json')
        # The search box (Photon): the synthetic stadium answers to its name, nothing else is known.
        q=urllib.parse.parse_qs(urllib.parse.urlparse(u).query).get('q',[''])[0]; st=SCAN['stadium'][0]
        feats=[{'type':'Feature','geometry':{'type':'Point','coordinates':[float(st['lon']),float(st['lat'])]},'properties':{'name':'Central Stadium','osm_key':'leisure','osm_value':'stadium','city':'Testville','country':'Testland'}}] if 'stadium' in q.lower() else []
        return r.fulfill(body=json.dumps({'features':feats}), content_type='application/json')
    if 'wikidata.org' in u: return r.fulfill(body=json.dumps({'entities':{}}), content_type='application/json')
    if 'en.wikipedia.org/w/api.php' in u and 'list=geosearch' in u:
        q=urllib.parse.parse_qs(urllib.parse.urlparse(u).query); lat,lon=[float(x) for x in q['gscoord'][0].split('|')]
        # Every sight of the synthetic city has an article right on top of it.
        return r.fulfill(body=json.dumps({'query':{'geosearch':[{'title':f'Sight at {lat:.3f},{lon:.3f}','dist':8}]}}), content_type='application/json')
    if 'en.wikipedia.org/api/rest_v1/page/summary/' in u:
        return r.fulfill(body=json.dumps({'extract':'This landmark was built in 1931 and is loved by the runners of Testville. It is open every day of the year.','content_urls':{'desktop':{'page':'https://en.wikipedia.org/wiki/Test'}}}), content_type='application/json')
    if '127.0.0.1' in u: return r.continue_()
    return r.abort()
INIT='''
window.__spoken=[]; window.__wake=0;
// A search service that never answers (the SEARCH step types "oakhang"): the request stays open until the app gives up on it.
(() => { const real = window.fetch.bind(window); window.fetch = (url, opts = {}) => (String(url).includes('oakhang') ? new Promise((res, rej) => opts.signal && opts.signal.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')))) : real(url, opts)); })();
class U { constructor(t){ this.text=t; this.lang=''; } }
window.SpeechSynthesisUtterance=U;
Object.defineProperty(window,'speechSynthesis',{value:{
  speak(u){ if(u.text.trim()) window.__spoken.push({text:u.text, lang:u.lang, voice:u.voice&&u.voice.name}); setTimeout(()=>u.onend&&u.onend(),30); },
  cancel(){}, getVoices(){ return [{lang:'en-US',localService:true,name:'Samantha',voiceURI:'u-sam'},{lang:'en-US',localService:true,name:'Zoe (Premium)',voiceURI:'com.apple.voice.premium.en-US.Zoe'},{lang:'en-US',localService:true,name:'Zoe',voiceURI:'com.apple.voice.compact.en-US.Zoe'},{lang:'en-US',localService:true,name:'Tom (Enhanced)',voiceURI:'com.apple.voice.enhanced.en-US.Tom'},{lang:'he-IL',localService:true,name:'Carmit',voiceURI:'u-car'},{lang:'en-GB',localService:true,name:'Daniel',voiceURI:'u-dan'},{lang:'en-AU',localService:true,name:'Karen',voiceURI:'u-kar'},{lang:'en-US',localService:true,name:'Aaron',voiceURI:'u-aar'},{lang:'en-IE',localService:true,name:'Moira',voiceURI:'u-moi'},{lang:'en-IN',localService:true,name:'Rishi',voiceURI:'u-ris'}]; },
  addEventListener(){} }});
Object.defineProperty(navigator,'wakeLock',{value:{ request: async()=>{ window.__wake++; return { release: async()=>{} }; } }});
'''
logs=[]
def spoken(pg): return pg.evaluate('window.__spoken')
# The wheel of the distance and the time. turn() puts its two columns on the rows with these words, the way the
# keyboard does (through each column's unseen slider); row() is what the box over the wheel says.
TURN = "([box, a, b]) => { const cols = [...document.querySelectorAll(box + ' .wheel-col')]; [a, b].forEach((want, i) => { const rows = [...cols[i].querySelectorAll('.wheel-stop')].map((r) => r.textContent), k = rows.indexOf(want), sl = cols[i].querySelector('input'); if (k < 0) throw new Error('the wheel has no row ' + want + ' among ' + rows.join(' ')); sl.value = String(k); sl.dispatchEvent(new Event('input', { bubbles: true })); }); }"
def turn(pg, a, b, box='#distanceWheel'): pg.evaluate(TURN, [box, a, b]); pg.wait_for_timeout(250)
def row(pg): return pg.inner_text('#distanceNow').replace('\n', ' ').strip()
def on_wheel(pg, box='#distanceWheel'): return pg.eval_on_selector_all(box + ' .wheel-col', "cs => cs.map(c => c.querySelector('.wheel-stop.on').textContent)")
# Opens a route's pop-up: one tap when that route is the picked one (it shows "Choose this route"),
# two when another was picked (the first tap picks it).
def open_route(q, sel='.card:nth-child(1)'):
    q.click(sel); q.wait_for_timeout(250)
    if q.is_hidden('#routeAsk'): q.click(sel); q.wait_for_timeout(250)
with sync_playwright() as p:
    b=p.chromium.launch()
    ctx=b.new_context(viewport={'width':390,'height':844}, geolocation={'latitude':lat0,'longitude':lon0}, permissions=['geolocation'], device_scale_factor=2)
    ctx.add_init_script(INIT)
    pg=ctx.new_page(); pg.route('**/*', route)
    pg.on('console', lambda m: m.type in ('error','warning') and logs.append(f'{m.type}: {m.text}'))
    pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
    pg.goto('http://127.0.0.1:8766/index.html'); pg.wait_for_timeout(900)
    # First open with no way of signing in on offer: straight to the cover, nothing asked, nothing remembered
    # (so the sign-up page can be offered at a later open). The name and the photo are offered by the menu.
    assert pg.is_hidden('#profile') and pg.is_hidden('#welcome') and pg.is_visible('.mode-card[data-nav="run"]') and pg.evaluate("localStorage.getItem('rtt-profile')") is None, 'the first open must go straight to the cover and ask for nothing'
    pg.click('#homeMenu'); pg.wait_for_timeout(250)
    print('first open goes straight to the cover | the menu offers:', pg.text_content('#railName'), '/', pg.text_content('#railRuns'))
    assert pg.text_content('#railName')=='Set up your profile', 'the menu offers a guest the profile'
    pg.click('#railUser'); pg.wait_for_timeout(300)
    print('profile page from the menu:', pg.is_visible('#profile'), '|', pg.text_content('#profileTitle'), '| skip offered:', pg.is_visible('#profileSkip'))
    pg.click('#profileSave'); print('empty name refused:', pg.text_content('#profileMsg'))
    pg.fill('#profileName', 'Uri Kedem')
    print('no e-mail field:', pg.query_selector('#profileEmail') is None)
    # a photo: the crop dialog opens, zoom and drag, keep it
    pg.set_input_files('#photoInput', ROOT+'/img/logo.png'); pg.wait_for_timeout(400)
    print('crop dialog:', pg.is_visible('#cropAsk')); pg.fill('#cropZoom', '1.6'); pg.dispatch_event('#cropZoom', 'input')
    pg.mouse.move(200, 500); pg.mouse.down(); pg.mouse.move(230, 520); pg.mouse.up()
    pg.click('#cropDone'); pg.wait_for_timeout(200)
    print('photo set on the big avatar:', pg.evaluate("document.getElementById('photoPick').style.backgroundImage.slice(0,30)"))
    pg.click('#profileSave'); pg.wait_for_timeout(200)
    print('profile saved:', pg.is_hidden('#profile'), '| rail:', pg.text_content('#railName'), '/', pg.text_content('#railAvatar'), '| stored:', pg.evaluate('JSON.parse(localStorage.getItem("rtt-profile")).name'))
    pg.click('#homeMenu'); pg.wait_for_timeout(250); pg.click('#railUser'); pg.wait_for_timeout(300)
    pg.click('#photoPick'); pg.wait_for_timeout(150); print('photo menu:', pg.is_visible('#photoAsk')); pg.click('#photoView'); pg.wait_for_timeout(150)
    print('viewer:', pg.is_visible('#photoViewer'), pg.evaluate("document.getElementById('photoViewerImg').naturalWidth")); pg.click('#photoViewer'); pg.wait_for_timeout(100)
    print('avatar size:', pg.evaluate("(() => { const i = new Image(); i.src = JSON.parse(localStorage.getItem('rtt-profile')).photo; return i.width; })()"), '| profile bytes:', pg.evaluate("localStorage.getItem('rtt-profile').length"))
    print('profile reopened shows the photo:', pg.evaluate("document.getElementById('photoPick').style.backgroundImage.startsWith('url(\"data:image/jpeg')"), '| rail avatar has photo:', pg.evaluate("document.getElementById('railAvatar').style.backgroundImage.length > 30"))
    # The photo must also be fitted to its circle, in the menu as on the profile page: drawn at its own size from
    # its corner (what a careless `background:` rule does), the small circle shows only the photo's blank corner.
    fit=pg.evaluate("['railAvatar','photoPick'].map((id) => { const c = getComputedStyle(document.getElementById(id)); return id + ' ' + c.backgroundSize + ' ' + c.backgroundPosition; })")
    print('photo fitted to its circle:', fit)
    assert fit==['railAvatar cover 50% 50%', 'photoPick cover 50% 50%'], fit
    pg.screenshot(path=f'{S}/nav-0g-profile.png'); pg.click('#profileBack'); pg.wait_for_timeout(200)
    pg.click('.mode-card[data-nav="run"]'); pg.wait_for_timeout(200)
    pg.wait_for_function("document.getElementById('startLine').textContent.includes('Your location')", timeout=8000)
    # SHEET: a short drag of the handle is enough to make the sheet bigger or smaller, both ways; a wobble of the
    # finger changes nothing; a long drag from the bottom goes all the way up; a tap still opens and closes it.
    # (A message from the step before may still be on the screen, across the top where the tall sheet's handle
    # comes to rest: it leaves by itself after six seconds, and the drags wait for that.)
    pg.wait_for_selector('#toast', state='hidden', timeout=8000)
    def drag_sheet(dy):
        box=pg.locator('#sheetGrab').bounding_box(); x=box['x']+box['width']/2; y=box['y']+box['height']/2
        pg.mouse.move(x,y); pg.mouse.down(); pg.mouse.move(x,y+dy/2,steps=3); pg.mouse.move(x,y+dy,steps=3); pg.mouse.up(); pg.wait_for_timeout(350)
        return pg.get_attribute('#sheet','data-pos')
    assert pg.get_attribute('#sheet','data-pos')=='half'
    pg.evaluate("document.getElementById('sheet').dataset.pos='full'"); pg.wait_for_timeout(350)
    print('SHEET at its tallest, what lies over the handle:', pg.evaluate("(() => { const g = document.getElementById('sheetGrab').getBoundingClientRect(); const at = (f) => { const el = document.elementFromPoint(g.left + g.width * f, g.top + g.height / 2); return el ? (el.closest('.brand') ? 'brand pill' : el.closest('#mapBack') ? 'Start point button' : el.closest('#sheetGrab') ? 'handle' : (el.id || el.className)) : null; }; return { top: Math.round(g.top), left: at(0.15), middle: at(0.5), right: at(0.85) }; })()"))
    pg.evaluate("document.getElementById('sheet').dataset.pos='half'"); pg.wait_for_timeout(350)
    moves=[('up 40',drag_sheet(-40)),('up 40 at the top',drag_sheet(-40)),('down 40',drag_sheet(40)),('wobble 12',drag_sheet(12)),('down 40',drag_sheet(40)),('down 40 at the bottom',drag_sheet(40)),('up 30',drag_sheet(-30)),('down 30',drag_sheet(30)),('up 560',drag_sheet(-560)),('down 700',drag_sheet(700))]
    print('SHEET:', moves)
    assert [m[1] for m in moves]==['full','full','half','half','peek','peek','half','peek','full','peek'], moves
    pg.click('#sheetGrab'); pg.wait_for_timeout(350)
    assert pg.get_attribute('#sheet','data-pos')=='half', 'a tap on the handle opens the sheet from its smallest'
    # DISTILL: the start is shown in the middle of the map that can be seen, above the sheet, also when the
    # phone's location arrived while the cover was still up (the sheet had no size then).
    pg.wait_for_timeout(250); ease=pg.evaluate("(() => { const e = window.__rtt.map._gl._lastEase || {}; return { offset: e.offset || null, want: (130 - (document.getElementById('sheet').offsetHeight + 24)) / 2 }; })()")
    print('start from the location shown above the sheet: asked', ease['offset'], '| half the covered height:', ease['want'])
    assert ease['offset'] and ease['offset'][0]==0 and abs(ease['offset'][1]-ease['want'])<=2 and ease['offset'][1] < -80, 'the start must be shown in the middle of the visible map when the planner opens'
    # Running spots appear before any search, as soon as the start is known.
    tile_hits=[]
    pg.on('request', lambda rq: tile_hits.append(rq.url) if rq.url.endswith('.pbf') else None)
    # Run in laps: the spots list is the menu; one tap on a track opens the distance dialog.
    print('streets style: spots list hidden:', pg.is_hidden('#spotsPrefs'), '| distance shown:', pg.is_visible('#distanceRow'))
    # Plan by time: minutes at the runner's usual pace (6:00 min/km before any run is logged).
    pg.click('#planBy [data-v="min"]'); pg.wait_for_timeout(100)
    # No pace is assumed: the search waits for the runner to pick one (no usual pace before the first logged run).
    print('BY TIME: unit:', pg.text_content('#distanceUnit'), '| hint:', pg.text_content('#distanceHint'), '| msg:', pg.text_content('#distanceMsg'), '| go disabled without a pace:', pg.is_disabled('#goBtn'))
    # PACE: the pace has a wheel of its own under the time's (minutes and seconds in fives), and nothing else: the named paces
    # (Easy, Steady, Brisk, Fast, My usual pace) are gone (Uri, Dec 15, 2026: "irrelevant"). Nothing is assumed: the box asks
    # for a pace until the runner opens it, and opening it chooses the pace it stands on (Uri, Dec 14, 2026).
    pace=lambda: pg.evaluate("({ box: document.getElementById('paceNow').innerText.replace(/\\s+/g, ' ').trim(), on: [...document.querySelectorAll('#paceWheel .wheel-col')].map((c) => c.querySelector('.wheel-stop.on').textContent), range: window.__rtt.state.paceRange, open: !document.getElementById('paceWheel').hidden, exp: document.getElementById('paceRow').getAttribute('aria-expanded'), msg: document.getElementById('distanceMsg').textContent, about: document.getElementById('distanceAbout').hidden ? '' : document.getElementById('distanceAbout').textContent, btn: document.getElementById('goBtn').textContent.trim(), red: document.getElementById('distanceMsg').classList.contains('error'), sheet: document.getElementById('sheet').dataset.pos, boxSeen: (() => { const c = document.getElementById('paceBox').getBoundingClientRect(), g = document.querySelector('.go-bar').getBoundingClientRect(); return c.bottom <= g.top + 1; })(), go: !document.getElementById('goBtn').disabled, said: document.getElementById('paceMin').getAttribute('aria-valuetext'), names: [...document.querySelectorAll('#paceWheel input')].map((i) => i.getAttribute('aria-label')), unit: document.getElementById('paceUnit').textContent, named: document.querySelectorAll('#paceChips, [data-pace]').length })")
    p0=pace(); print('PACE before any pick:', p0)
    assert p0['box']=='Pick a pace' and p0['range'] is None and not p0['go'] and not p0['open'] and pg.is_visible('#paceBox') and p0['named']==0, 'no pace is assumed: the box asks for one, the search waits, and no named paces are offered'
    # The Time path (the design review of Dec 14, 2026): the grey button says what is missing, choosing Time lifts the
    # sheet so the pace's box is in view above the button, and nothing is written in red.
    assert p0['btn']=='Pick a pace first' and p0['sheet']=='full' and p0['boxSeen'] and p0['msg']=='' and not p0['red'] and p0['about']=='', 'by time with no pace the button says "Pick a pace first", the sheet has risen so the pace box is in view, and no red line is shown'
    pg.click('#paceRow'); pg.wait_for_timeout(600); p1=pace(); print('PACE opened:', p1)
    assert p1['open'] and p1['exp']=='true' and p1['box']=='6:00 min/km' and p1['on']==['6',':00'] and p1['range']==[360,360] and p1['go'] and p1['about']=='About 5.0 km' and p1['btn']=='Find my routes' and p1['msg']=='', 'opening the wheel chooses the pace it stands on (6:00 with no run logged); the time\'s box says how far that is, and the search can go'
    assert p1['names']==['Minutes','Seconds'] and p1['unit']=='min/km' and p1['said']=='6:00 min/km', 'its columns are minutes and seconds, named for a screen reader, which is told the pace'
    turn(pg,'5',':00','#paceWheel'); p2=pace()
    assert p2['box']=='5:00 min/km' and p2['range']==[300,300], 'turned to 5:00 the pace is 5:00'
    turn(pg,'10',':55','#paceWheel'); pg.wait_for_timeout(900); p3=pace(); print('PACE past its slow end:', p3['box'], p3['on'], p3['range'])
    assert p3['box']=='10:00 min/km' and p3['on']==['10',':00'] and p3['range']==[600,600], 'slower than 10:00 cannot be chosen: the wheel rests at 10:00'
    pg.click('#distanceRow'); pg.wait_for_timeout(500)
    assert not pace()['open'] and pg.is_visible('#distanceWheel'), 'one wheel at a time: opening the time closes the pace'
    pg.click('#paceRow'); pg.wait_for_timeout(500)
    assert pace()['open'] and pg.is_hidden('#distanceWheel'), 'and opening the pace closes the time'
    # Back on Distance the sheet Time lifted goes back to where it rested, so the map is seen again (the polish pass, Dec 15, 2026).
    pg.click('#paceRow'); pg.wait_for_timeout(400)
    pg.click('#planBy [data-v="km"]'); pg.wait_for_timeout(600)
    assert pg.get_attribute('#sheet','data-pos')=='half', 'back on Distance the sheet Time lifted goes back to where it rested'
    pg.click('#planBy [data-v="min"]'); pg.wait_for_timeout(700)
    pg.click('#paceRow'); pg.wait_for_timeout(600); turn(pg,'6',':30','#paceWheel'); p4=pace()
    assert p4['open'] and p4['box']=='6:30 min/km' and p4['range']==[390,390], 'the pace is kept across Distance and back, and turned to 6:30 it is 6:30'
    # In miles the pace is the wheel's own, to the second (kept as whole seconds a kilometer, 5:00 a mile came back as 4:59:
    # found on Dec 14, 2026, when Uri asked whether miles had been checked).
    pg.evaluate("window.__rtt.navigate('settings')"); pg.wait_for_timeout(400); pg.click('#setUnits [data-v="mi"]'); pg.wait_for_timeout(200); pg.evaluate("window.__rtt.navigate('run')"); pg.wait_for_timeout(500)
    mi0=pace(); off=[]
    for m,sec in (('5',':00'),('5',':05'),('5',':45'),('8',':20'),('12',':35'),('16',':00')):
        turn(pg,m,sec,'#paceWheel'); q=pace()
        if q['box']!=f'{m}{sec} min/mi' or not q['about'].startswith('About ') or not q['about'].endswith(' mi'): off.append((m+sec, q['box'], q['about']))
    turn(pg,'16',':30','#paceWheel'); pg.wait_for_timeout(900); slow=pace()
    print('PACE in miles: 6:30 a km shows as', mi0['box'], mi0['on'], '| paces that came back changed:', off, '| past 16:00 rests at', slow['box'], slow['on'])
    assert mi0['box']=='10:28 min/mi' and mi0['on']==['10',':28'] and mi0['unit']=='min/mi', 'in miles the same pace is shown a mile (6:30 a kilometer is 10:28), on a row of its own'
    assert off==[] and slow['box']=='16:00 min/mi' and slow['on']==['16',':00'], 'a pace turned to in miles is that pace to the second; the wheel ends at 16:00'
    pg.evaluate("window.__rtt.navigate('settings')"); pg.wait_for_timeout(400); pg.click('#setUnits [data-v="km"]'); pg.wait_for_timeout(200); pg.evaluate("window.__rtt.navigate('run')"); pg.wait_for_timeout(500)
    turn(pg,'6',':30','#paceWheel'); pg.wait_for_timeout(300)
    pg.click('#paceRow'); pg.wait_for_timeout(300)
    assert not pace()['open'] and pace()['box']=='6:30 min/km', 'a second tap closes the pace wheel, the choice kept'
    pg.evaluate("(() => { const s = document.getElementById('sheet'); s.dataset.pos = 'half'; s.scrollTop = 0; })()"); pg.wait_for_timeout(300)
    print('pace picked: msg:', pg.text_content('#distanceMsg'), '| km:', pg.evaluate('window.__rtt.state.distanceKm'), '| go enabled:', not pg.is_disabled('#goBtn'))
    turn(pg, '0', '00'); pg.wait_for_timeout(700); print('too short (0 h 00) rests at:', row(pg), on_wheel(pg)); assert row(pg)=='10 min' and on_wheel(pg)==['0','10'] and pg.evaluate('window.__rtt.state.minutes')==10, 'a time under ten minutes cannot be chosen: the wheel rests at 10'; turn(pg, '0', '30')
    pg.click('#planBy [data-v="km"]'); pg.wait_for_timeout(100)
    print('back to distance:', row(pg), pg.text_content('#distanceUnit'), '| km:', pg.evaluate('window.__rtt.state.distanceKm'))
    # WHEEL: the distance and the time are chosen on a wheel that opens under its box (Uri, Dec 14, 2026: upright columns
    # under a band, kilometers and tenths, hours and minutes in fives). Nothing is typed; the limits cannot be passed.
    km=lambda: pg.evaluate('window.__rtt.state.distanceKm')
    wheel=lambda: pg.evaluate("(() => { const w = document.getElementById('distanceWheel'), r = w.getBoundingClientRect(), go = document.querySelector('.go-bar').getBoundingClientRect(); return { open: !w.hidden, exp: document.getElementById('distanceRow').getAttribute('aria-expanded'), sheet: document.getElementById('sheet').dataset.pos, above: w.hidden || r.bottom <= go.top + 1, rows: w.hidden ? 0 : Math.round(r.height / 44), said: document.getElementById('distanceInput').getAttribute('aria-valuetext'), names: [...w.querySelectorAll('input')].map((i) => i.getAttribute('aria-label')), words: [...w.querySelectorAll('.wheel-word')].map((x) => x.textContent) }; })()")
    col=lambda i, up=0: pg.evaluate("([i, up]) => { const r = document.querySelectorAll('#distanceWheel .wheel-col')[i].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2 - up * 44]; }", [i, up])
    pg.evaluate("window.__rtt.setDistanceKm(5)"); pg.wait_for_timeout(200); w0=wheel()
    assert row(pg)=='5 km' and not w0['open'] and w0['exp']=='false' and pg.eval_on_selector('#distanceBox', "e => e.querySelectorAll('input[type=text]').length")==0, 'as the planner opens the wheel is closed, its box says 5 km, and there is no box to type in'
    pg.click('#distanceRow'); pg.wait_for_timeout(700); w1=wheel()
    print('WHEEL opened:', w1, '| on:', on_wheel(pg))
    assert w1['open'] and w1['exp']=='true' and w1['sheet']=='full' and w1['above'] and w1['rows']==5 and on_wheel(pg)==['5','.0'], 'a tap on the box opens five rows under it, lifts the sheet, and all of the wheel is above the button'
    assert w1['names']==['Kilometers','Tenths of a kilometer'] and w1['words']==['','km'] and w1['said']=='5 km', 'the columns are kilometers and tenths, named for a screen reader, which is told the value'
    pg.focus('#distanceInput'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(500)
    assert row(pg)=='6 km' and km()==6 and wheel()['said']=='6 km', 'the right arrow turns the kilometers one row, and the planner has the distance at once'
    rings=pg.eval_on_selector_all('#distanceWheel .wheel-col', "cs => cs.map(c => getComputedStyle(c).outlineStyle !== 'none' && parseFloat(getComputedStyle(c).outlineWidth) >= 2)")
    assert rings==[True, False], 'the column the keyboard is on shows a ring, and only that one'
    # The keyboard meets the box and the two sliders and nothing else of the wheel; a row keeps 44 points for the finger
    # although its figure is drawn smaller; Escape puts the wheel away (the design review of Dec 14, 2026).
    stops=pg.evaluate("[...document.querySelectorAll('#distanceBox *')].filter((e) => e.tabIndex >= 0 && e.getClientRects().length).map((e) => e.id || e.className)")
    rowbox=pg.evaluate("(() => { const rows = [...document.querySelector('#distanceWheel .wheel-col').querySelectorAll('.wheel-stop')], on = rows.findIndex((r) => r.classList.contains('on')), a = rows[on + 1].getBoundingClientRect(), b = rows[on + 2].getBoundingClientRect(); return { h: Math.round(a.height), gap: Math.round(b.top - a.bottom) }; })()")
    print('WHEEL keyboard stops:', stops, '| a row off the band:', rowbox)
    assert stops==['distanceRow','distanceInput','distanceInput2'] and rowbox=={'h':44,'gap':0}, 'the Tab key stops at the box and the two sliders only; a row off the band is still 44 points high, with no gap to the next'
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    assert pg.is_hidden('#distanceWheel') and pg.evaluate("document.activeElement.id")=='distanceRow', 'Escape puts the wheel away and the keyboard is back on its box'
    pg.click('#distanceRow'); pg.wait_for_timeout(600)
    x,y=col(1); pg.mouse.move(x,y); pg.mouse.wheel(0,88); pg.wait_for_timeout(900)
    assert row(pg)=='6.2 km' and km()==6.2, 'the wheel of a mouse turns the column under it: two rows of tenths'
    x,y=col(0,1); pg.mouse.click(x,y); pg.wait_for_timeout(900)
    assert row(pg)=='5.2 km' and km()==5.2, 'a tap on the row above turns the wheel to it (no swipe needed)'
    turn(pg,'42','.9'); at_once=km(); pg.wait_for_timeout(900)
    print('WHEEL past the marathon: at once', at_once, '| at rest', on_wheel(pg), row(pg))
    assert at_once==42.2 and km()==42.2 and on_wheel(pg)==['42','.2'] and row(pg)=='42.2 km', 'turned to 42 and .9 the planner never has more than 42.2, and the tenths spring back to .2'
    pg.evaluate("window.__rtt.setDistanceKm(4.9)"); pg.wait_for_timeout(300)
    assert row(pg)=='4.9 km' and km()==4.9 and on_wheel(pg)==['4','.9'] and wheel()['open'], 'a distance from elsewhere (4.9 km) is shown and kept exactly, and the wheel stays open'
    pg.click('#planBy [data-v="min"]'); pg.wait_for_timeout(200); turn(pg,'1','30'); wt=wheel()
    print('WHEEL time:', row(pg), wt['names'], wt['words'], wt['said'], pg.evaluate('window.__rtt.state.minutes'))
    assert row(pg)=='1 h 30 min' and pg.evaluate('window.__rtt.state.minutes')==90 and wt['names']==['Hours','Minutes'] and wt['words']==['h','min'] and wt['said']=='1 h 30 min', 'by time the columns are hours and minutes; 1 and 30 is 90 minutes, written "1 h 30 min"'
    turn(pg,'6','55'); pg.wait_for_timeout(900)
    assert pg.evaluate('window.__rtt.state.minutes')==360 and on_wheel(pg)==['6','00'] and row(pg)=='6 h', 'past six hours the wheel rests at 6 h'
    turn(pg,'0','30')
    # A tap on the map lowers the sheet with the wheel still open; back on Distance the open wheel is lifted into view again,
    # not left under the button (found on the iPhone's engine, Dec 15, 2026).
    pg.evaluate("document.getElementById('sheet').dataset.pos='half'"); pg.wait_for_timeout(350)
    pg.click('#planBy [data-v="km"]'); pg.wait_for_timeout(700); w3=wheel()
    print('WHEEL back to distance from a lowered sheet:', w3['sheet'], '| above the button:', w3['above'])
    assert w3['open'] and w3['sheet']=='full' and w3['above'], 'back on Distance with the wheel open, the sheet rises and all of the wheel is above the button'
    pg.evaluate("window.__rtt.setDistanceKm(5)"); pg.wait_for_timeout(200)
    pg.click('#distanceRow'); pg.wait_for_timeout(300); w2=wheel()
    assert not w2['open'] and w2['exp']=='false' and row(pg)=='5 km', 'a second tap on the box closes the wheel, the choice kept'
    assert w2['sheet']=='half', 'and the sheet the wheel lifted goes back to where it rested, so the map is seen again'
    pg.evaluate("(() => { const s = document.getElementById('sheet'); s.dataset.pos = 'half'; s.scrollTop = 0; })()"); pg.wait_for_timeout(300)  # the sheet as the next steps expect it
    # Offline pack: the area around the start is saved on the phone, and the sheet says so.
    print('OFFLINE before: button:', pg.text_content('#offlineBtn'), '| note hidden:', pg.is_hidden('#offlineNote'))
    pg.click('#offlineBtn'); pg.wait_for_selector('#offlineNote:not([hidden])', timeout=60000); pg.wait_for_timeout(300)
    print('OFFLINE after: note:', pg.text_content('#offlineNote'), '| button:', pg.text_content('#offlineBtn'), '| toast:', pg.text_content('#toast')[:70], '| pack:', pg.evaluate('JSON.parse(localStorage.getItem("rtt-offline"))[0].tiles'))
    pg.click('#runStyle [data-style="laps"]'); pg.wait_for_timeout(100)
    print('laps style: distance hidden:', pg.is_hidden('#distanceRow'), '| go hidden:', pg.is_hidden('#goBtn'))
    pg.wait_for_selector('#spotsPrefs .place', timeout=30000)
    print('pins before tiles? tiles requested so far:', len(tile_hits), '| early list:', pg.eval_on_selector_all('#spotsPrefs .place', 'els=>els.map(e=>e.innerText.replace(/\\n+/g," | "))'))
    # No city-wide scan any more (Nominatim policy): the spots are the ones the loaded map covers.
    pg.wait_for_function("/nearby · tap one/.test(document.getElementById('spotsHint').textContent) && document.querySelectorAll('#spotsPrefs .place').length >= 1", timeout=30000)
    print('prefs spots:', pg.eval_on_selector_all('#spotsPrefs .place', 'els=>els.map(e=>e.innerText.replace(/\\n+/g," | "))'), '| hint:', pg.text_content('#spotsHint'), '| pins:', pg.eval_on_selector_all('.place-pin','e=>e.length'))
    pg.screenshot(path=f'{S}/nav-0a-spots.png')
    pg.click('#spotsPrefs .place.track'); pg.wait_for_timeout(200)
    print('asks for distance:', pg.is_visible('#lapsAsk'), '| title:', pg.text_content('#lapsAskTitle'), '| go ready:', not pg.is_disabled('#lapsGo'), '| wheel on:', on_wheel(pg, '#lapsWheel'))
    plan_km=pg.evaluate('window.__rtt.state.distanceKm'); want=[str(int(plan_km)), '.'+str(round(plan_km*10)%10)]
    assert on_wheel(pg, '#lapsWheel')==want and not pg.is_disabled('#lapsGo') and pg.text_content('#lapsUnit')=='km', 'the Laps wheel opens on the planner\'s distance, with its button ready'
    pg.screenshot(path=f'{S}/nav-0c-ask.png')
    turn(pg, '6', '.0', '#lapsWheel'); print('hint:', pg.text_content('#lapsMsg'), '| go enabled:', not pg.is_disabled('#lapsGo'))
    pg.click('#lapsGo'); pg.wait_for_timeout(400)
    print('dialog closed:', pg.is_hidden('#lapsAsk'), '| distance field now:', row(pg))
    print('laps result:', pg.eval_on_selector_all('.card','els=>els.map(e=>e.innerText.replace(/\\n+/g," | "))'), '| results visible:', pg.is_visible('#resultsView'), '| cards:', pg.eval_on_selector_all('.card','e=>e.length'))
    pg.screenshot(path=f'{S}/nav-0b-laps-first.png')
    # The route is picked when it arrives and says what a tap does: one tap opens the pop-up with the facts and the Start button
    assert pg.eval_on_selector_all('.card .card-go','e=>e.filter(x=>getComputedStyle(x).visibility==="visible").map(x=>x.textContent)')==['Choose this route'], 'the picked route must show "Choose this route"'
    assert pg.text_content('#resultsNote').endswith('Tap a route to see it on the map, then choose it.'), 'until a route has been tapped, a line under the routes says how to choose one'
    pg.click('.card:nth-child(1)'); pg.wait_for_timeout(200)
    assert pg.is_visible('#routeAsk'), 'one tap on the picked route must open its pop-up'
    print('route pop-up:', pg.is_visible('#routeAsk'), '|', pg.text_content('#routeAskName'), '| card:', pg.eval_on_selector('.card.on .card-dist','e=>e.textContent'), pg.eval_on_selector_all('.card.on li','e=>e.map(x=>x.textContent)'))
    # DISTILL (Nov 30, 2026): the sheet of a chosen route says only what the card does not: its name as the title, run it
    # now or download it for later, and one quiet row. The distance and the facts stay on the card, said once.
    # (Dec 7, 2026: the route's file for a watch is a link in that row, never a third button: "a chosen route offers two things".)
    sheet=pg.evaluate("(() => { const s = document.querySelector('#routeAsk .ask-card'); return { repeats: !!s.querySelector('#routeAskDist, #routeAskFacts, .route-pop-dist, .route-pop-facts'), actions: [...s.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => b.id) }; })()")
    print('DISTILL route sheet:', sheet)
    assert not sheet['repeats'] and sheet['actions'][:2]==['startRunBtn','saveRouteBtn'] and sheet['actions'][2:]==['voiceBtn','demoRunBtn','reportRouteBtn','watchRouteBtn','routeAskClose'], sheet
    assert pg.evaluate("[document.getElementById('watchRouteBtn').className, document.getElementById('watchRouteBtn').textContent.trim(), document.querySelectorAll('#routeAsk .ask-card > button').length]")==['link','Export GPX for a watch',2], 'the watch file is a quiet link; the sheet holds two buttons'
    pg.screenshot(path=f'{S}/nav-0e-popup.png')
    print('voice link:', pg.text_content('#voiceBtn'))
    pg.click('#voiceBtn'); pg.wait_for_timeout(200)
    print('settings page:', pg.is_visible('#settings'), '| rows:', pg.eval_on_selector_all('.voice-row','e=>e.map(r=>r.innerText.replace(/\\n+/g," "))'), '| hint hidden:', pg.is_hidden('#voiceHint'), '| more:', pg.is_visible('#voiceMore'))
    pg.click('.voice-row:nth-child(2) .play'); pg.wait_for_timeout(100)
    print('preview spoke:', spoken(pg)[-1]['text'][:40], 'with', spoken(pg)[-1]['voice'], '| selected:', pg.eval_on_selector('.voice-row.on b','e=>e.textContent'))
    pg.click('#voiceMore'); pg.wait_for_timeout(100); print('more voices:', pg.eval_on_selector_all('.voice-row b','e=>e.map(x=>x.textContent)'), '| link:', pg.text_content('#voiceMore'))
    pg.click('#voiceMore'); pg.wait_for_timeout(100); print('collapsed:', pg.eval_on_selector_all('.voice-row','e=>e.length'), '| link:', pg.text_content('#voiceMore'))
    pg.click('#voiceDiag'); print('diag:', pg.text_content('#voiceDiagList')[:80].replace('\n',' / ')); pg.click('#voiceDiag'); print('diag hidden:', pg.is_hidden('#voiceDiagList'))
    pg.screenshot(path=f'{S}/nav-0f-settings.png', full_page=False)
    pg.click('#setUnits [data-v="mi"]'); pg.wait_for_timeout(200)
    print('warn labels in miles:', pg.eval_on_selector_all('#setWarn button','e=>e.map(b=>b.textContent)'))
    pg.click('#setWarn [data-v="300"]'); pg.click('#setQuiet'); pg.click('#setQuiet')
    print('saved settings:', pg.evaluate('localStorage.getItem("rtt-settings")'))
    pg.click('#settingsBack'); pg.wait_for_timeout(150)
    print('miles: voice link:', pg.text_content('#voiceBtn'), '| card:', pg.eval_on_selector('.card.on .card-dist','e=>e.textContent'), '| stat labels:', pg.text_content('#statDistLabel'), pg.text_content('#statPaceLabel'))
    pg.evaluate('window.__spoken.length=0')
    print('route pop-up still open behind the voice dialog:', pg.is_visible('#routeAsk'))
    pg.click('#reportRouteBtn'); pg.wait_for_timeout(150)
    print('report from pop-up:', pg.is_visible('#reportAsk'), '|', pg.text_content('#reportSub')); pg.click('#reportCancel'); print('report cancelled:', pg.is_hidden('#reportAsk'))
    pg.click('.card:nth-child(1)'); pg.wait_for_timeout(200)
    pg.click('#routeAskClose'); print('pop-up closed:', pg.is_hidden('#routeAsk'))
    pg.click('#backBtn'); pg.wait_for_timeout(300)
    print('back to prefs, spots still listed:', pg.eval_on_selector_all('#spotsPrefs .place', 'e=>e.length'), 'pins:', pg.eval_on_selector_all('.place-pin','e=>e.length'))
    # ---- One way: from the start to a place chosen in the sheet; the finish is searched like the start ----
    pg.click('#runStyle [data-style="oneway"]'); pg.wait_for_timeout(100)
    # No distance or time to choose: the run is as long as the way there (Uri, Dec 1, 2026).
    print('ONE WAY: finish field shown:', pg.is_visible('#destInput'), '| distance hidden:', pg.is_hidden('#distanceRow'), '| plan-by hidden:', pg.is_hidden('#planBy'), '| go disabled without a finish:', pg.is_disabled('#goBtn'), '| spots hidden:', pg.is_hidden('#spotsPrefs'))
    pg.fill('#destInput', 'Central Stadium'); pg.wait_for_selector('#destResults li[role=option]', timeout=5000)
    print('finish suggestions:', pg.eval_on_selector_all('#destResults li[role=option] .main', 'e=>e.map(x=>x.textContent)'))
    pg.click('#destResults li[role=option]'); pg.wait_for_timeout(300)
    print('finish set:', pg.text_content('#destLine'), '| pin on map:', pg.eval_on_selector_all('.dest-pin','e=>e.length'), '| go enabled:', not pg.is_disabled('#goBtn'))
    pg.click('#goBtn'); pg.wait_for_selector('#resultsView:not([hidden]) .card', timeout=30000); pg.wait_for_timeout(400)
    ow=pg.eval_on_selector_all('.card','els=>els.map(e=>e.innerText.replace(/\\n+/g," | "))')
    for c in ow: print('ONE-WAY CARD:', c)
    print('one-way cards:', len(ow), '| all one way:', all('One way' in c for c in ow), '| sub:', pg.text_content('#resultsSub'), '| finish label on map:', pg.eval_on_selector_all('.map-label','e=>e.filter(x=>x.textContent==="Finish").length'), '| ends at the stadium:', pg.evaluate("(() => { const r = window.__rtt.state.routes[0]; const p = r.latlngs[r.latlngs.length-1]; return Math.round(Math.hypot((p[0]-%s)*110574,(p[1]-%s)*94300)) + ' m from the stadium label (the street nearest it)'; })()" % (SCAN['stadium'][0]['lat'], SCAN['stadium'][0]['lon'])))
    pg.screenshot(path=f'{S}/nav-0e-oneway.png')
    # The demo run follows it like any route and ends at the finish, said as the destination.
    open_route(pg)
    print('one-way pop-up:', pg.text_content('#routeAskName'), '|', pg.eval_on_selector_all('.card.on li','e=>e.map(x=>x.textContent)'))
    pg.evaluate('window.__spoken.length=0')
    pg.click('#demoRunBtn'); pg.wait_for_timeout(300); pg.click('#navDemo')  # x6 -> x15
    pg.wait_for_function("!document.getElementById('navFinish').hidden", timeout=90000)
    print('one-way demo done:', pg.text_content('#finishTitle'), '| route type:', pg.evaluate('window.__rtt.nav.active.route.type'), '| said at the end:', [x['text'][:50] for x in spoken(pg) if 'Route complete' in x['text']], '| never "back at the start":', not any('back at the start' in s['text'] for s in spoken(pg)))
    pg.screenshot(path=f'{S}/nav-0f-oneway-finish.png')
    pg.click('#finishDone'); pg.wait_for_timeout(300); pg.click('#backBtn'); pg.wait_for_timeout(200)
    pg.click('#runStyle [data-style="streets"]'); pg.wait_for_timeout(100)
    print('streets again: finish field hidden:', pg.is_hidden('#destInput'), '| finish pin gone:', pg.eval_on_selector_all('.dest-pin','e=>e.length')==0, '| finish kept:', pg.evaluate('window.__rtt.state.dest?.label'))
    pg.click('#distanceRow'); pg.wait_for_timeout(400); turn(pg, '8', '.0'); wheel_open_before_search=pg.is_visible('#distanceWheel')
    vis = lambda: pg.eval_on_selector_all('#landscape [data-pref]', 'els=>els.filter(e=>getComputedStyle(e).display!=="none").map(e=>e.dataset.pref+(e.getAttribute("aria-pressed")==="true"?"*":""))')
    print('RUN MODE chips:', vis(), '| label:', pg.text_content('#landscapeLabel'), '| mode attr:', pg.evaluate('document.body.dataset.mode'))
    pg.click('[data-pref="green"]')
    pg.screenshot(path=f'{S}/nav-0-prefs.png')
    # Sightseeing is a mode of its own: enter the tour from the menu, and only Sightseeing stays on display (locked on).
    pg.click('#appMenu'); pg.wait_for_timeout(250); pg.click('.rail-item[data-nav="tour"]'); pg.wait_for_timeout(300)
    assert pg.is_hidden('#landscape') and pg.text_content('#landscapeLabel')=='Landmarks on the way' and pg.text_content('#goBtn')=='Find my tour routes' and pg.is_visible('#tourNote') and pg.text_content('#modeBadge')=='Explorer tour', 'inside the tour the sheet offers no single-choice "Mode": it says what the tour does, and the button names the tour'
    print('TOUR MODE chips:', vis(), '| label:', pg.text_content('#landscapeLabel'), '| note shown:', pg.is_visible('#tourNote'), '| prefs:', pg.evaluate('JSON.stringify(window.__rtt.state.prefs)'), '| badge:', pg.text_content('#modeBadge'), '| go:', pg.text_content('#goBtn'))
    pg.screenshot(path=f'{S}/nav-0d-tour-prefs.png')
    print('search hidden after start set:', pg.is_hidden('#searchForm'), '| start-point button:', pg.is_visible('#mapBack'))
    pg.click('#goBtn'); pg.wait_for_selector('#resultsView:not([hidden]) .card', timeout=30000); pg.wait_for_timeout(500)
    assert wheel_open_before_search and pg.evaluate("document.getElementById('distanceWheel').hidden && document.getElementById('distanceRow').getAttribute('aria-expanded') === 'false'"), 'pressing the button puts the open wheel away'
    pg.screenshot(path=f'{S}/nav-1-results.png')
    print('sheet pos after results:', pg.get_attribute('#sheet','data-pos'))
    pg.click('#sheetGrab'); pg.wait_for_timeout(400)
    print('after handle tap:', pg.get_attribute('#sheet','data-pos'), '| strip:', pg.eval_on_selector_all('#routeStrip button','e=>e.map(b=>b.textContent)'), '| sheet height:', pg.evaluate("document.getElementById('sheet').offsetHeight"))
    pg.screenshot(path=f'{S}/nav-1a-peek.png')
    pg.click('#routeStrip button:nth-child(2)'); pg.wait_for_timeout(200)
    print('strip selects:', pg.evaluate('window.__rtt.state.selected'))
    pg.click('#sheetGrab'); pg.wait_for_timeout(400); print('back to half:', pg.get_attribute('#sheet','data-pos'))
    pg.click('#mapBack'); pg.wait_for_timeout(200); print('search back:', pg.is_visible('#searchForm'))
    # The "Starting from …" line is a shortcut to the same search.
    pg.click('#backBtn'); pg.wait_for_timeout(200); pg.click('#startLine b'); pg.wait_for_timeout(200)
    print('start line opens the search:', pg.is_visible('#searchForm'), '| focused:', pg.evaluate('document.activeElement.id'))
    pg.click('#goBtn'); pg.wait_for_selector('#resultsView:not([hidden]) .card', timeout=30000); pg.wait_for_timeout(300)
    for c in pg.eval_on_selector_all('.card','els=>els.map(e=>e.innerText.replace(/\\n+/g," | "))'): print('CARD:', c)
    print('exactly 3 routes:', pg.eval_on_selector_all('.card','e=>e.length')==3, '| start buttons on the sheet:', pg.eval_on_selector_all('#resultsView .primary','e=>e.length'))
    print('sight pins on map:', pg.eval_on_selector_all('.sight-pin','e=>e.length'))
    # Another route: the first tap picks it and moves "Choose this route" to it, the second opens its pop-up.
    pg.click('.card:nth-child(2)'); pg.wait_for_timeout(250)
    assert pg.is_hidden('#routeAsk') and pg.evaluate('window.__rtt.state.selected')==1 and pg.eval_on_selector_all('.card','els=>els.map(e=>getComputedStyle(e.querySelector(".card-go")).visibility)')==['hidden','visible','hidden'], 'a tap on another route picks it, and only the picked route shows the button'
    pg.click('.card:nth-child(2)'); pg.wait_for_timeout(250)
    assert pg.is_visible('#routeAsk') and pg.text_content('#routeAskName')==pg.text_content('.card:nth-child(2) .card-name'), 'the second tap opens the pop-up of that route'
    pg.click('#routeAskClose'); pg.wait_for_timeout(200)
    assert 'Tap a route' not in pg.text_content('#resultsNote'), 'once a route has been tapped, the line that says how to choose one is put away'
    open_route(pg); pg.wait_for_timeout(1300)
    print('STORIES on the tour route:', pg.evaluate("(() => { const r = window.__rtt.state.routes[window.__rtt.state.selected]; return (r.sights||[]).map(s => s.name + ': ' + (s.story ? s.story.slice(0, 40) + '…' : s.story)); })()"))
    pg.click('#routeAskClose'); pg.wait_for_timeout(200)
    print('places list:', pg.eval_on_selector_all('#places .place', 'els=>els.map(e=>e.innerText.replace(/\\n+/g," | "))'))
    print('place pins:', pg.eval_on_selector_all('.place-pin', 'e=>e.length'))
    pg.screenshot(path=f'{S}/nav-1b-places.png')
    # Tap the track in the list -> popup -> "Run laps here" -> new card selected
    pg.click('#places .place.track')
    pg.wait_for_function("/Website/.test(window.__openPopup||'')", timeout=8000)
    html = pg.evaluate('window.__openPopup')
    print('popup links:', re.findall(r'href="([^"]+)"[^>]*>([^<]+)<', html), '| facts:', re.findall(r'place-facts">([^<]+)<', html))
    pg.click('#places .place.park'); pg.wait_for_function("/Wikipedia/.test(window.__openPopup||'')", timeout=8000)
    print('park popup links:', re.findall(r'href="([^"]+)"[^>]*>([^<]+)<', pg.evaluate('window.__openPopup')))
    pg.evaluate('(h)=>{const d=document.createElement("div");d.id="popPreview";d.style.cssText="position:fixed;left:16px;top:120px;z-index:3000;background:#fff;border-radius:12px;padding:12px;box-shadow:0 10px 40px rgba(0,0,0,.3);width:280px";d.innerHTML=h;document.body.appendChild(d);}', html)
    pg.screenshot(path=f'{S}/nav-1d-popup.png'); pg.evaluate('document.getElementById("popPreview").remove()')
    pg.click('#places .place.track'); html = pg.evaluate('window.__openPopup')
    print('popup:', (html or '').replace('\n',' ')[:160])
    pg.evaluate('(h)=>{const d=document.createElement("div");d.id="tmpPop";d.innerHTML=h;document.body.appendChild(d);}', html)
    pg.evaluate('document.querySelector("#tmpPop .place-run").click()'); pg.evaluate('document.getElementById("tmpPop").remove()'); pg.wait_for_timeout(200)
    print('asks again in results view:', pg.is_visible('#lapsAsk')); pg.click('#lapsQuick [data-km="8"]'); print('quick-chip hint:', pg.text_content('#lapsMsg')); pg.click('#lapsGo'); pg.wait_for_timeout(400)
    cards=pg.eval_on_selector_all('.card','els=>els.map(e=>(e.classList.contains("on")?"[ON] ":"")+e.innerText.replace(/\\n+/g," | "))')
    print('laps card:', [c for c in cards if 'Laps' in c])
    pg.screenshot(path=f'{S}/nav-1c-laps.png')
    # back to the first route for the rest of the test: tap it -> pop-up -> demo
    open_route(pg)
    print('pop-up for route 1:', pg.is_visible('#routeAsk'), pg.text_content('#routeAskName'))
    # DESIGN (Nov 30, 2026): the routes offered are never the orange of the primary action, on their cards and on the
    # map alike; a card says its kind of route beside the distance, not over the name.
    offered=pg.evaluate("(() => { const cards = [...document.querySelectorAll('#cards .card')]; return { c: cards.map((c) => c.style.getPropertyValue('--c')), strokes: [...new Set([...document.querySelectorAll('#map polyline')].map((l) => l.getAttribute('stroke')))], badgeInDist: cards.every((c) => !c.querySelector('.card-top .badge')), swatch: getComputedStyle(cards[0].querySelector('.swatch')).backgroundColor }; })()")
    print('DESIGN routes offered:', offered)
    assert offered['c'][0]=='var(--route-1)' and offered['swatch']=='rgb(11, 95, 255)', offered
    # (the lines take the day's colours or the night's from the map itself, which is dark after 19:00)
    blue,edge=('#5c9dff','#0a0c0e') if pg.evaluate("window.__rtt.map.theme")=='dark' else ('#0b5fff','#fff')
    assert blue in offered['strokes'] and edge in offered['strokes'] and '#ff5500' not in offered['strokes'], 'a route on offer is drawn in its own colour for the map at this hour, never in the orange'
    assert offered['badgeInDist'], 'the kind of route sits on the distance line, not over the name'
    # ---- demo run ----
    pg.click('#demoRunBtn'); pg.wait_for_timeout(300)
    print('body navigating:', pg.evaluate("document.body.classList.contains('navigating')"), 'wake:', pg.evaluate('window.__wake'))
    # DESIGN: the route being run is always the orange, over a dark edge; the turn banner is the dark panel with the
    # arrow in the orange; the numbers of the run have even digits.
    run_look=pg.evaluate("(() => { const cs = (q) => getComputedStyle(document.querySelector(q)); return { strokes: [...new Set([...document.querySelectorAll('#map polyline')].map((l) => l.getAttribute('stroke')))], banner: cs('.nav-banner').backgroundColor, arrow: cs('.nav-arrow').color, digits: cs('#statDist').fontVariantNumeric, strip: cs('#statTime').fontVariantNumeric, toTurn: cs('.nav-dist').fontVariantNumeric, buttons: Math.round(document.getElementById('endBtn').getBoundingClientRect().height) }; })()")
    print('DESIGN on the run:', run_look)
    assert '#ff5500' in run_look['strokes'] and ('#111315' in run_look['strokes'] or '#0a0c0e' in run_look['strokes']) and blue not in run_look['strokes'], 'the route being run is the orange over a dark edge'
    # DOT: the runner's own dot is in the part of the map that can be seen, between the turn banner and the panel
    # (it lay under the panel: the audit of Nov 30, 2026). The map is told what lies over it, measured from the pieces.
    where="(() => { const r = (q) => { const e = document.querySelector(q); return e && e.getClientRects().length ? e.getBoundingClientRect() : null; }; const d = r('.user-dot'), b = r('.nav-top'), p = r('.nav-bottom'), pad = window.__rtt.map.gl.getPadding(); return { x: d.left + d.width / 2, y: d.top + d.height / 2, banner: [b.left, b.right, b.bottom], panel: [p.left, p.top, p.right, p.width], pad: pad, w: innerWidth, h: innerHeight }; })()"
    pg.wait_for_function("window.__rtt.map.gl.getPadding().bottom > 0", timeout=15000)  # the first fix of the run has moved the map
    pg.wait_for_timeout(600); dot=pg.evaluate(where); print('DOT upright:', dot)
    assert dot['panel'][3]>=dot['w']*0.7 and abs(dot['pad']['bottom']-(dot['h']-dot['panel'][1]))<=2 and abs(dot['pad']['top']-dot['banner'][2])<=2, 'the map is told how tall the panel and the banner are'
    assert dot['banner'][2]+20<dot['y']<dot['panel'][1]-30, 'the runner\'s dot is clear of the banner and at least 30 points above the panel'
    # The phone turned sideways during the run: the panel becomes a column at the side and the dot is in what is left.
    pg.set_viewport_size({'width':844,'height':390}); pg.wait_for_timeout(2500); side=pg.evaluate(where); print('DOT sideways:', side)
    assert side['panel'][3]<side['w']*0.7 and side['pad']['bottom']==0 and abs(side['pad']['right']-(side['w']-side['panel'][0]))<=2, 'sideways the panel is a column and the map is told its width'
    assert side['x']<side['panel'][0]-20 and side['banner'][2]<side['y']<side['h']-20, 'sideways the dot is beside the panel and below the banner'
    pg.set_viewport_size({'width':390,'height':844}); pg.wait_for_timeout(2500); again=pg.evaluate(where)
    assert again['banner'][2]+20<again['y']<again['panel'][1]-30, 'turned upright again, the dot is back between the banner and the panel'
    assert run_look['banner']=='rgb(17, 19, 21)' and run_look['arrow']=='rgb(255, 85, 0)', run_look
    assert all('tabular-nums' in run_look[k] for k in ('digits','strip','toTurn')) and run_look['buttons']>=56, run_look
    # The screen is kept on for every run; there is no setting for it any more.
    assert pg.evaluate('window.__wake')>=1, 'the screen is not kept awake during the run'
    assert pg.query_selector('#setAwake') is None, 'the Keep the screen on setting is still on the page'
    pg.click('#navDemo'); pg.click('#navDemo')  # x6 -> x15 -> x1 ; set back to 15
    pg.click('#navDemo'); pg.click('#navDemo')
    print('demo badge:', pg.text_content('#navDemo'))
    pg.wait_for_timeout(9000)
    pg.screenshot(path=f'{S}/nav-2-demo.png')
    # DISTILL: the note of the run (keep the screen on, or what the phone does when locked) is read as the run starts and
    # then makes room for the map; the panel is shorter for it.
    assert pg.is_hidden('#navNote') and pg.evaluate("document.getElementById('navNote').textContent.length")>20, 'the note of the run is put away once the run is under way'
    print('banner:', pg.inner_text('#navBanner').replace('\n',' | '), '| stats:', pg.inner_text('.nav-stats').replace('\n',' '))
    pg.click('#pauseBtn'); d1=pg.text_content('#statDist'); pg.wait_for_timeout(2500); d2=pg.text_content('#statDist')
    print('paused keeps distance:', d1==d2, d1, d2, '| button:', pg.text_content('#pauseBtn').strip())
    pg.click('#pauseBtn'); pg.wait_for_timeout(1500)
    pg.click('#muteBtn'); n1=len(spoken(pg)); pg.wait_for_timeout(4000); n2=len(spoken(pg)); pg.click('#muteBtn')
    print('mute silences:', n1==n2)
    print('DEMO SPOKEN:'); [print('   ', s['lang'], s['text']) for s in spoken(pg)[:16]]
    print('demo voices used:', sorted(set(s.get('voice') or '-' for s in spoken(pg))))
    print('miles spoken:', [x['text'] for x in spoken(pg) if 'mile' in x['text'] or 'feet' in x['text']][:3], '| km spoken:', any('kilometer' in x['text'] for x in spoken(pg)))
    pg.click('#endBtn'); print('end needs confirm:', pg.text_content('#endBtn').strip()); pg.click('#endBtn'); pg.wait_for_timeout(300)
    print('demo finish card:', pg.is_visible('#navFinish'), '|', pg.text_content('#finishTitle'), '|', pg.text_content('#finishSub'), '| save hidden:', pg.is_hidden('#finishSave'), '| done shown:', pg.is_visible('#finishDone'), '| said:', spoken(pg)[-1]['text'])
    pg.screenshot(path=f'{S}/nav-2b-demo-finish.png')
    assert pg.is_hidden('#finishHome'), 'a demo run is not offered the way back'
    pg.click('#finishDone'); pg.wait_for_timeout(300)
    print('after end, nav hidden:', pg.is_hidden('#navView'), 'results shown:', pg.is_visible('#resultsView'))
    pg.click('#appMenu'); pg.wait_for_timeout(200); pg.click('.rail-item[data-nav="settings"]'); pg.wait_for_timeout(200)
    print('settings from the menu:', pg.is_visible('#settings')); pg.click('#setUnits [data-v="km"]'); pg.click('#settingsBack'); pg.wait_for_timeout(200)
    print('back to km:', pg.eval_on_selector('.card.on .card-dist','e=>e.textContent'), pg.text_content('#distanceHint'))
    # ---- GPS run along the route ----
    pg.evaluate('window.__spoken.length=0')
    pts=pg.evaluate('window.__rtt.state.routes[window.__rtt.state.selected].latlngs')
    ctx.set_geolocation({'latitude':pts[0][0],'longitude':pts[0][1],'accuracy':5})
    pg.click('.card.on'); pg.wait_for_timeout(200); pg.click('#startRunBtn'); pg.wait_for_timeout(300)
    # A real run starts on a count of three: the count covers the screen, nothing runs yet, and a tap on it starts at once.
    count=pg.evaluate("({shown: !document.getElementById('countdown').hidden, n: document.getElementById('countNum').textContent, running: document.body.classList.contains('navigating'), popup: !document.getElementById('routeAsk').hidden, focus: document.activeElement.id, under: [...document.body.children].filter(e => !e.inert && !e.hidden && !['SCRIPT'].includes(e.tagName) && !['toast','status','liveSay','drawerBackdrop'].includes(e.id) && getComputedStyle(e).display !== 'none').map(e => e.id)})")
    print('COUNT of three:', count)
    assert count['shown'] and count['n']=='3' and not count['running'] and not count['popup'] and count['under']==['countdown'], 'the count of three must cover the screen before a real run, with nothing under it in reach'
    pg.wait_for_timeout(1000); assert pg.text_content('#countNum')=='2' and not pg.evaluate("document.body.classList.contains('navigating')"), 'the count goes down a second at a time'
    pg.click('#countdown'); pg.wait_for_timeout(500)
    assert pg.is_hidden('#countdown') and pg.evaluate("document.body.classList.contains('navigating')"), 'a tap on the count starts the run at once'
    # walk ~2.2 km in 12 m steps
    def dist(a,b): return math.hypot((a[0]-b[0])*110574,(a[1]-b[1])*111320*math.cos(math.radians(a[0])))
    walked=0; i=0; cur=pts[0]; shots=0
    while walked<2200 and i<len(pts)-1:
        nxt=pts[i+1]; L=dist(cur,nxt)
        if L<12: cur=nxt; i+=1; walked+=L; continue
        t=12/L; cur=[cur[0]+(nxt[0]-cur[0])*t, cur[1]+(nxt[1]-cur[1])*t]; walked+=12
        ctx.set_geolocation({'latitude':cur[0],'longitude':cur[1],'accuracy':6}); pg.wait_for_timeout(60)
        if shots==0 and pg.inner_text('#navDist') and 'Turn' in pg.inner_text('#navText') and walked>300: pg.screenshot(path=f'{S}/nav-3-gps.png'); shots=1
    pg.wait_for_timeout(600)
    print('GPS banner:', pg.inner_text('#navBanner').replace('\n',' | '), '| stats:', pg.inner_text('.nav-stats').replace('\n',' '))
    hero=pg.evaluate("(async () => { await document.fonts.load('italic 700 40px \"Barlow Condensed\"'); const d = document.getElementById('statDist'), cs = getComputedStyle(d), small = getComputedStyle(document.getElementById('statTime')); return { hero: d.parentElement.className, size: parseFloat(cs.fontSize), others: parseFloat(small.fontSize), face: cs.fontFamily.split(',')[0], italic: cs.fontStyle, loaded: document.fonts.check('italic 700 40px \"Barlow Condensed\"'), small: document.querySelectorAll('#navView .nav-stats b').length, label: document.getElementById('statDistLabel').textContent }; })()")
    print('RUN SCREEN big number:', hero)
    assert hero['hero']=='nav-hero' and hero['size']>=2.5*hero['others'] and hero['small']==3 and hero['label'], 'the distance run is the one big number, with time, pace and what is left under it'
    assert 'Barlow Condensed' in hero['face'] and hero['italic']=='italic' and hero['loaded'], 'the numbers are in their own face, kept in the app'
    print('GPS SPOKEN:'); [print('   ', s['lang'], s['text']) for s in spoken(pg)]
    # off route
    off=[cur[0]+0.0009, cur[1]+0.0009]
    for k in range(4): ctx.set_geolocation({'latitude':off[0]+k*0.00005,'longitude':off[1],'accuracy':6}); pg.wait_for_timeout(150)
    pg.wait_for_timeout(400); pg.screenshot(path=f'{S}/nav-4-off.png')
    print('OFF banner:', pg.inner_text('#navBanner').replace('\n',' | '), '| last:', spoken(pg)[-1]['text'], '| no off-route words:', not any('off the route' in x['text'] for x in spoken(pg)), '| chime ctx:', pg.evaluate('typeof AudioContext'))
    # report a problem from the run: the dialog, a reason, the stored report (the mailto: can't be followed headless)
    # DISTILL: "Something wrong here? Report it" is offered while the run is paused, not all the time.
    assert pg.is_hidden('#reportRunBtn') and pg.is_visible('#homeBtn'), 'on the move the panel offers the way back, not the report'
    pg.click('#pauseBtn'); pg.wait_for_timeout(150)
    assert pg.is_visible('#reportRunBtn'), 'paused, the report is offered'
    pg.click('#reportRunBtn'); pg.wait_for_timeout(150)
    print('report dialog:', pg.is_visible('#reportAsk'), '|', pg.text_content('#reportSub'), '| send disabled:', pg.is_disabled('#reportSend'))
    pg.click('#reportReasons [data-reason="sidewalk"]'); pg.fill('#reportNote', 'Gate locked at the park entrance')
    pg.screenshot(path=f'{S}/nav-4b-report.png')
    pg.click('#reportSend'); pg.wait_for_timeout(300)
    rep=pg.evaluate('JSON.parse(localStorage.getItem("rtt-reports")||"[]")')
    print('report stored:', len(rep), rep[-1] if rep else None, '| dialog closed:', pg.is_hidden('#reportAsk'), '| toast:', pg.text_content('#toast'))
    pg.click('#pauseBtn'); pg.wait_for_timeout(150)
    assert pg.is_hidden('#reportRunBtn'), 'running again, the report is put away'
    # stay off the line for 12+ s: a new route from here is planned
    pg.evaluate('window.__spoken.length=0'); t0=time.time(); rerouted=False
    while time.time()-t0 < 16:
        ctx.set_geolocation({'latitude':off[0]+0.0002,'longitude':off[1],'accuracy':6}); pg.wait_for_timeout(500)
        if pg.evaluate('window.__rtt.nav?.active?.navigator?.rerouted||0'): rerouted=True; break
    pg.wait_for_timeout(500)
    print('REROUTED:', rerouted, '| banner:', pg.inner_text('#navBanner').replace('\n',' | '), '| said:', [s['text'] for s in spoken(pg)][-2:], '| lines:', pg.evaluate('window.__rtt.nav?.active?.lines?.length'))
    pg.screenshot(path=f'{S}/nav-4c-reroute.png')
    # "Take me back": two taps, then the rest of the run is the shortest way to the start.
    pg.click('#homeBtn'); print('home armed:', pg.text_content('#homeBtn'))
    pg.click('#homeBtn'); pg.wait_for_timeout(500); print('home toast:', pg.text_content('#toast'))
    print('HOME ROUTE:', pg.evaluate('!!window.__rtt.nav.active.route.home'), '|', pg.text_content('#navText'), '| to go:', pg.text_content('#statLeft'), pg.text_content('#statLeftLabel'), '| said:', [s['text'] for s in spoken(pg)[-1:]], '| button:', pg.text_content('#homeBtn'))
    pg.evaluate('window.__stubMap._drag()'); print('recenter visible after drag:', pg.is_visible('#recenterBtn'))
    pg.click('#recenterBtn'); print('recenter hidden after tap:', pg.is_hidden('#recenterBtn'))
    # end the GPS run: it is saved to the journal with a picture (tiles are blocked here, so the plain version)
    pg.click('#endBtn'); pg.click('#endBtn'); pg.wait_for_timeout(500)
    print('finish card:', pg.is_visible('#navFinish'), '|', pg.text_content('#finishTitle'), '|', pg.text_content('#finishSub'), '| save/delete shown:', pg.is_visible('#finishSave'), pg.is_visible('#finishDelete'), '| clock stopped:', pg.evaluate('window.__rtt.nav.active.navigator.finished'))
    assert pg.is_hidden('#finishSub'), 'Save run and Delete run ask the question themselves: no line above them repeats it'
    # The card says which run it was: the route's name under the heading (and the town of the start, when the map names one).
    where=pg.evaluate("({ shown: !document.getElementById('finishWhere').hidden, name: document.getElementById('finishName').textContent, route: window.__rtt.nav.active.route.name, town: document.getElementById('finishTown').textContent, townHidden: document.getElementById('finishTown').hidden, known: window.__rtt.state.start.town?.name || '', under: document.getElementById('finishTitle').nextElementSibling.id, size: parseFloat(getComputedStyle(document.getElementById('finishName')).fontSize), gap: Math.round(document.getElementById('finishWhere').getBoundingClientRect().top - document.getElementById('finishTitle').getBoundingClientRect().bottom) })")
    print('FINISH card names the run:', where)
    assert where['shown'] and where['name']==where['route'] and where['name'] and where['under']=='finishWhere' and where['size']==17 and where['gap']==4, 'the finish card names the route right under its heading'
    assert where['town']==where['known'] and where['townHidden']==(where['known']==''), 'and the town of the start under the name, left out when the map names none'
    # DELETE takes two taps: the first asks again and changes nothing, and left alone it is "Delete run" once more.
    pg.click('#finishDelete'); pg.wait_for_timeout(250)
    armed=pg.evaluate("({ text: document.getElementById('finishDelete').textContent, card: !document.getElementById('navFinish').hidden, run: !!window.__rtt.nav.active, weight: getComputedStyle(document.getElementById('finishDelete')).fontWeight, said: document.getElementById('liveSay').textContent })")
    print('DELETE first tap:', armed)
    assert armed=={'text':'Tap again to delete','card':True,'run':True,'weight':'700','said':'Tap again to delete'}, 'the first tap on Delete run only asks for a second one'
    pg.wait_for_timeout(3100)
    assert pg.text_content('#finishDelete')=='Delete run' and pg.is_visible('#navFinish') and pg.evaluate("getComputedStyle(document.getElementById('finishDelete')).fontWeight")!='700', 'three seconds later the button is Delete run again and the run is still there'
    pg.screenshot(path=f'{S}/nav-5b-finish.png')
    # TAKE ME BACK on the finish card: ended away from the start, the card offers the way back, and it is part of the
    # same run (Uri, Nov 27, 2026): the card closes, the run goes on with its distance, its clock and its track, leading home.
    run_now="(() => { const a = window.__rtt.nav.active; return { od: a.navigator.odometer, el: a.navigator.elapsed, track: a.track.length, finished: a.navigator.finished }; })()"
    was=pg.evaluate(run_now)
    assert was['finished'] and pg.is_visible('#finishHome') and pg.text_content('#finishHome')=='Take me back to the start', 'a run ended away from its start offers the way back on the finish card'
    pg.evaluate('window.__spoken.length=0'); pg.click('#finishHome'); pg.wait_for_timeout(700)
    on=pg.evaluate("({ card: document.getElementById('navFinish').hidden, running: document.body.classList.contains('navigating'), said: window.__spoken.map((x) => x.text).join(' | '), toGo: document.getElementById('statLeft').textContent, end: document.getElementById('endBtn').textContent.trim() })")
    print('TAKE ME BACK from the finish card:', on)
    assert on['card'] and on['running'] and not pg.evaluate(run_now)['finished'] and 'Taking you back to the start' in on['said'] and on['end']=='End run', 'the card closes and the same run goes on, with the way home said'
    for q in pg.evaluate('window.__rtt.nav.active.route.latlngs')[1:14]:
        ctx.set_geolocation({'latitude':q[0],'longitude':q[1],'accuracy':5}); pg.wait_for_timeout(220)
    now=pg.evaluate(run_now)
    print('TAKE ME BACK the run goes on:', {'metres more': round(now['od']-was['od']), 'points more': now['track']-was['track'], 'seconds more': round((now['el']-was['el'])/1000, 1)})
    assert now['od'] > was['od'] + 5 and now['track'] > was['track'] and now['el'] > was['el'], 'the way back adds to the same run: its distance, its track and its time'
    pg.click('#endBtn'); pg.click('#endBtn'); pg.wait_for_timeout(500)
    assert pg.is_visible('#navFinish') and pg.evaluate(run_now)['finished'], 'and it is ended like any run'
    fin=pg.evaluate("({ pts: (document.querySelector('#finishTrack polyline')?.getAttribute('points') || '').split(' ').length, marks: document.querySelectorAll('#finishTrack circle').length, hero: document.getElementById('finishHero').innerText.replace(/\\n/g, ' '), stats: document.querySelectorAll('#finishStats > div').length, order: [...document.querySelector('.finish-card').children].map(e => e.id).filter(Boolean).slice(0, 5) })")
    print('FINISH card:', fin)
    assert fin['pts']>10 and fin['marks']==2 and fin['stats']==2 and fin['order']==['finishTitle','finishWhere','finishTrack','finishHero','finishStats'] and fin['hero'].split(' ')[0]==pg.text_content('#statDist'), 'the finish card shows the line that was run, then the distance large, then time and pace'
    pg.click('#finishSave'); pg.wait_for_timeout(1500)
    assert pg.is_hidden('#finishHome'), 'a saved run no longer offers the way back'
    print('after save:', pg.text_content('#finishSub'), '| share shown:', pg.is_visible('#finishShare'), '| done shown:', pg.is_visible('#finishDone'), '| toast:', pg.text_content('#toast'))
    pg.click('#finishDone'); pg.wait_for_timeout(300); print('nav hidden:', pg.is_hidden('#navView'))
    pg.click('#appMenu'); pg.wait_for_timeout(200); print('rail runs line:', pg.text_content('#railRuns')); pg.click('.rail-item[data-nav="runs"]'); pg.wait_for_timeout(600)
    assert pg.is_hidden('#runsEmpty') and pg.is_hidden('#runsTowns') and pg.eval_on_selector('#runsSummary b','e=>e.textContent').endswith('km') and pg.eval_on_selector('#runsSummary span','e=>e.textContent').startswith('in 1 run · '), 'My runs leads with how far in all; a run without a town shows no towns'
    print('journal:', pg.text_content('#runsSummary'), '| cards:', pg.eval_on_selector_all('.run-card','e=>e.map(c=>c.innerText.replace(/\\n+/g," | "))'), '| thumb has picture:', pg.evaluate("!!document.querySelector('.run-card .thumb').style.backgroundImage"))
    pg.screenshot(path=f'{S}/nav-6-journal.png')
    pg.click('.run-card'); pg.wait_for_timeout(300)
    print('run page:', pg.text_content('#runTitle'), '| picture:', pg.evaluate("document.getElementById('runPic').naturalWidth+'x'+document.getElementById('runPic').naturalHeight"), '| facts:', pg.eval_on_selector_all('#runFacts li','e=>e.map(x=>x.textContent)'))
    pg.screenshot(path=f'{S}/nav-7-run.png')
    print('GPX export offered:', pg.is_visible('#runGpx'), '| gpx text:', pg.evaluate("(async () => { const r = await window.__rtt.journal.get((await window.__rtt.journal.list())[0].id); const g = (await import('/js/journal.js')).runGpx(r); return g.slice(0, 38) + ' … trkpts ' + (g.match(/<trkpt /g) || []).length + ', timed ' + /<trkpt [^>]*><time>/.test(g); })()"))
    print('show-on-map gone:', pg.query_selector('#runShowMap') is None)
    pg.click('#runPicBtn'); pg.wait_for_timeout(500); print('route viewer:', pg.is_visible('#runMapPage'), '|', pg.text_content('#runMapTitle'), '|', pg.text_content('#runMapFoot'), '| app untouched (results hidden):', pg.is_hidden('#resultsView') or pg.is_hidden('#runs')==False)
    pg.screenshot(path=f'{S}/nav-7b-runmap.png')
    pg.click('#runMapBack'); pg.wait_for_timeout(200); print('back to run page:', pg.is_visible('#runPage') and pg.is_hidden('#runMapPage'))
    with pg.expect_download() as dl: pg.click('#runShare')
    print('share image:', dl.value.suggested_filename, '| on-plan fact:', [f for f in pg.eval_on_selector_all('#runFacts li','e=>e.map(x=>x.textContent)') if 'planned line' in f])
    pg.click('#runAgain'); pg.wait_for_selector('#resultsView:not([hidden]) .card', timeout=40000); pg.wait_for_timeout(300)
    print('run again planned:', pg.eval_on_selector_all('.card','e=>e.length'), 'routes from', pg.text_content('#resultsSub'))
    # A link that carries the start (a hotel's QR code): straight to the planner with that start.
    pg.goto('http://127.0.0.1:8766/index.html?start=32.0812,34.7791&name=Test%20Hotel&km=7&mode=tour'); pg.wait_for_timeout(1500)
    if pg.is_visible('#profile'): pg.click('#profileBack'); pg.wait_for_timeout(300)
    print('FROM LINK: view:', pg.evaluate('document.body.dataset.view'), '| mode:', pg.evaluate('window.__rtt.state.mode'), '| start:', pg.text_content('#startLine'), '| km:', pg.evaluate('window.__rtt.state.distanceKm'), '| input:', row(pg))
    LISTS=[]; pg.on('request', lambda rq: LISTS.append(rq.url) if '/data/' in rq.url else None)  # the lists of cities, for the SEARCH step
    # Hebrew: the page turns right to left, the texts and the spoken directions are Hebrew, and English comes back intact.
    pg.set_viewport_size({'width':390,'height':844}); pg.goto('http://127.0.0.1:8766/index.html'); pg.wait_for_timeout(1200)
    if pg.is_visible('#profile'): pg.click('#profileBack') if pg.is_visible('#profileBack') else pg.click('#profileSkip'); pg.wait_for_timeout(200)
    # SEARCH: the list is never left silent. Streets of the loaded map show at once with a "Searching…" line;
    # a service that does not answer is given up on; a failed search leaves a row that looks up what was typed.
    pg.evaluate("window.__rtt.navigate('run')"); pg.wait_for_timeout(400)
    pg.evaluate("document.getElementById('startLine').click()"); pg.wait_for_timeout(300)
    rows=lambda: pg.eval_on_selector_all('#searchResults li', "e=>e.map(x=>(x.getAttribute('role')==='option'?'* ':'  ')+x.textContent.trim().replace(/\\s+/g,' '))")
    pg.fill('#searchInput', 'oakhang'); pg.wait_for_timeout(500); pending=rows()
    pg.fill('#searchInput', 'oak'); pg.wait_for_timeout(120); pg.fill('#searchInput', 'oakhang'); pg.wait_for_timeout(450); typing=rows()
    print('SEARCH while waiting:', pending)
    assert pending==['  Searching\u2026'], pending
    pg.fill('#searchInput', 'Oak Street'); pg.wait_for_timeout(600); streets=rows()
    print('SEARCH streets of the map:', streets)
    assert len([x for x in streets if x.startswith('* Oak Street') and 'Street on your map' in x])==3, streets
    # A city is found with no search service at all: from the list the app carries (the big cities, then the
    # smaller towns of Europe and the Americas), while our proxy and the search service both refuse.
    pg.fill('#searchInput', 'Lisb'); pg.wait_for_timeout(1800); city=rows()
    print('SEARCH a city, every service down:', city)
    assert city[0]=='* Lisbon' and any(x.startswith('* Search for') for x in city) and 'Suggestions are not answering right now.' in city[-1], city
    pg.wait_for_function("window.__rtt.cityCount() > 100000", timeout=15000)
    pg.fill('#searchInput', 'Zerm'); pg.wait_for_timeout(1800); town=rows()
    print('SEARCH a small town, every service down:', town, '| places on the phone:', pg.evaluate('window.__rtt.cityCount()'))
    assert town[0]=='* Zermatt', town
    # Each list is asked for by what it holds (?v=<hash>), so the page can keep it across builds.
    assert any(re.search(r'/data/cities\.txt\?v=[0-9a-f]{8}$', u) for u in LISTS) and any(re.search(r'/data/towns\.txt\?v=[0-9a-f]{8}$', u) for u in LISTS), LISTS
    pg.fill('#searchInput', 'zzfail'); pg.wait_for_timeout(1800); failed=rows()
    print('SEARCH service refused:', failed)
    assert failed[0].startswith('* Search for \u201czzfail\u201d') and 'Suggestions are not answering right now.' in failed[-1], failed
    assert SEARCH_ASKED.get('zzfail')==1 and DIRECT_ASKED.get('zzfail')==1, (SEARCH_ASKED, DIRECT_ASKED)  # turned away by our proxy, then by the service itself: only then is the runner told
    # Our proxy down, the search service itself up: the runner gets the suggestions all the same.
    pg.fill('#searchInput', 'zzdirect'); pg.wait_for_timeout(2200); straight=rows()
    print('SEARCH proxy down, service asked itself:', straight, DIRECT_ASKED)
    assert straight[0]=='* Zzdirect Town' and DIRECT_ASKED.get('zzdirect')==1 and not any('not answering' in x for x in straight), straight
    # Answered by the proxy's stand-by service: the list credits that service, as its terms ask.
    pg.fill('#searchInput', 'zzgeo'); pg.wait_for_timeout(1500); standby=rows()
    print('SEARCH answered by the stand-by:', standby)
    assert standby[0]=='* Zzgeo Street Testville' and standby[-1].strip()=='Powered by Geoapify \u00b7 \u00a9 OpenStreetMap', standby
    # Turned away once: the app asks again by itself and the runner only ever sees the answer.
    pg.fill('#searchInput', 'zzonce'); pg.wait_for_timeout(1500); once=rows()
    print('SEARCH turned away once, asked again:', once, SEARCH_ASKED)
    assert once[0].startswith('* Zzonce Town') and SEARCH_ASKED.get('zzonce')==2 and not any('not answering' in x for x in once), once
    # Under a name stands its town and nothing else: no country, and a town itself has nothing under it.
    assert once[0]=='* Zzonce Town' and once[1]=='* Zzonce Street Zzonce Town' and not any('Testland' in x for x in once), once
    # A letter more: what the service said a letter ago stays on the list while it is asked again.
    pg.evaluate("(() => { const i=document.getElementById('searchInput'); i.value='zzonce s'; i.dispatchEvent(new Event('input',{bubbles:true})); })()"); atonce=rows()
    print('SEARCH a letter more, at once:', atonce)
    assert atonce[0].startswith('* Zzonce Street') and atonce[-1].strip()=='Searching\u2026' and not any('Zzonce Town Testland' in x for x in atonce[:1]), atonce
    pg.wait_for_timeout(900)
    pg.fill('#searchInput', 'zzfail'); pg.wait_for_timeout(1800)  # back to the refused search, for the look-up row
    pg.click('#searchResults li[role=option]'); pg.wait_for_function("document.getElementById('startLine').textContent.includes('Zz Place')", timeout=5000)
    print('SEARCH look-up of what was typed:', pg.text_content('#startLine'))
    pg.evaluate("document.getElementById('startLine').click()"); pg.wait_for_timeout(300)
    pg.fill('#searchInput', 'oakhang'); pg.wait_for_timeout(8900); gaveup=rows()
    print('SEARCH no answer in 8 s:', gaveup)
    assert any(x.startswith('* Search for') for x in gaveup) and 'Suggestions are not answering right now.' in gaveup[-1], gaveup
    pg.fill('#searchInput', 'Oak Street'); pg.wait_for_timeout(600); pg.click('#searchResults li[role=option]'); pg.wait_for_timeout(400)
    print('SEARCH picked a street of the map:', pg.text_content('#startLine'))
    assert 'Oak Street' in pg.text_content('#startLine')
    # LATER: on the route sheet the runner runs now or downloads the route for later. A downloaded route is listed
    # in the planner, survives closing the app, opens ready to start, and is deleted from Settings.
    if pg.is_visible('#resultsView'): pg.click('#backBtn'); pg.wait_for_timeout(200)
    assert pg.is_hidden('#savedRoutes'), 'no route was downloaded yet, but the list shows'
    pg.click('#goBtn'); pg.wait_for_selector('#resultsView:not([hidden]) .card', timeout=40000); pg.wait_for_timeout(300)
    open_route(pg)
    name=pg.text_content('#routeAskName')
    assert pg.is_visible('#startRunBtn') and pg.is_visible('#saveRouteBtn') and pg.is_hidden('#saveRouteNote'), 'the route sheet must offer Start run and Download for later'
    pg.click('#saveRouteBtn'); pg.wait_for_selector('#saveRouteNote:not([hidden])', timeout=40000)
    print('LATER downloaded:', name, '|', pg.text_content('#saveRouteNote'), '| button gone:', pg.is_hidden('#saveRouteBtn'))
    assert 'on this phone until' in pg.text_content('#saveRouteNote') and pg.is_hidden('#saveRouteBtn')
    pg.click('#routeAskClose'); pg.wait_for_timeout(200)
    # The app is closed and opened again: the route is still there, in the planner.
    pg.goto('http://127.0.0.1:8766/index.html'); pg.wait_for_timeout(1200)
    if pg.is_visible('#profile'): pg.click('#profileBack') if pg.is_visible('#profileBack') else pg.click('#profileSkip'); pg.wait_for_timeout(200)
    pg.evaluate("window.__rtt.navigate('run')"); pg.wait_for_timeout(500)
    listed=pg.eval_on_selector_all('#savedList .saved-row', "e=>e.map(x=>x.textContent.trim().replace(/\\s+/g,' '))")
    print('LATER listed after reopening:', listed)
    assert pg.is_visible('#savedRoutes') and len(listed)==1 and listed[0].startswith(name) and 'on this phone until' in listed[0], listed
    pg.click('#savedList .saved-row'); pg.wait_for_selector('#resultsView:not([hidden]) .card', timeout=10000); pg.wait_for_timeout(400)
    cards=pg.eval_on_selector_all('.card .card-name','e=>e.map(x=>x.textContent)')
    assert cards==[name], cards
    pg.click('.card:nth-child(1)'); pg.wait_for_timeout(300)
    if pg.is_hidden('#routeAsk'): pg.click('.card:nth-child(1)'); pg.wait_for_timeout(300)
    assert pg.is_visible('#saveRouteNote') and pg.is_hidden('#saveRouteBtn'), 'an opened downloaded route must say it is on the phone'
    n_before=len(spoken(pg)); pg.click('#demoRunBtn'); pg.wait_for_timeout(1500)
    said=[x['text'] for x in spoken(pg)[n_before:n_before+2]]
    print('LATER opened and running:', cards, '| navigating:', pg.evaluate("document.body.classList.contains('navigating')"), '| said:', said)
    assert pg.evaluate("document.body.classList.contains('navigating')") and said and 'Starting your' in said[0], said
    pg.click('#endBtn'); pg.click('#endBtn'); pg.wait_for_timeout(400); pg.click('#finishDone'); pg.wait_for_timeout(400)
    # Settings lists it with a Delete; after that it is gone from both lists.
    pg.evaluate("window.__rtt.navigate('settings')"); pg.wait_for_timeout(300)
    rows=pg.eval_on_selector_all('#setRoutes .set-row b','e=>e.map(x=>x.textContent)')
    assert rows==[name] and pg.is_hidden('#setRoutesNone'), rows
    pg.click('#setRoutes [data-del]'); pg.wait_for_function("document.querySelectorAll('#setRoutes .set-row').length===0", timeout=5000)
    print('LATER deleted in Settings:', pg.is_visible('#setRoutesNone'), '| still stored:', pg.evaluate("JSON.parse(localStorage.getItem('rtt-routes')||'[]').length"))
    assert pg.is_visible('#setRoutesNone') and pg.evaluate("JSON.parse(localStorage.getItem('rtt-routes')||'[]').length")==0
    pg.evaluate("window.__rtt.navigate('run')"); pg.wait_for_timeout(300)
    if pg.is_visible('#resultsView'): pg.click('#backBtn'); pg.wait_for_timeout(200)
    assert pg.is_hidden('#savedRoutes'), 'the deleted route is still listed in the planner'
    # TERMS: not in the menu any more; reached from the bottom of Settings, and it says what the relay is.
    assert pg.query_selector('.rail [data-nav="terms"]') is None, 'Terms & policy is still in the menu'
    pg.evaluate("window.__rtt.navigate('settings')"); pg.wait_for_timeout(300)
    pg.click('.settings [data-nav="terms"]'); pg.wait_for_timeout(300)
    terms=pg.inner_text('#terms')
    assert pg.is_visible('#terms') and 'relay' in terms and 'there is none' not in terms and 'Esri' not in terms, 'the terms page is not the corrected one'
    print('TERMS: opened from Settings; menu items:', pg.eval_on_selector_all('.rail .rail-item','e=>e.map(x=>x.textContent.trim().split("\\n")[0])'))
    pg.click('#termsBack'); pg.wait_for_timeout(300)
    # THEME: Dark in Settings turns the page and the map dark at once, survives a reload, and Bright puts both back.
    pg.evaluate("window.__rtt.navigate('settings')"); pg.wait_for_timeout(300)
    look=lambda: pg.evaluate("({theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, sheet: getComputedStyle(document.querySelector('.settings')||document.body).color, map: window.__rtt.map._theme, stored: JSON.parse(localStorage.getItem('rtt-settings')||'{}').theme})")
    bright=look(); pg.click('#setTheme [data-v="dark"]'); pg.wait_for_timeout(300); dark=look()
    print('THEME bright:', bright, '| dark:', dark)
    assert bright['theme']=='light' and bright['bg']=='rgb(250, 249, 246)', bright
    assert dark['theme']=='dark' and dark['bg']=='rgb(15, 17, 20)' and dark['map']=='dark' and dark['stored']=='dark', dark
    assert pg.get_attribute('#setTheme [data-v="dark"]','aria-checked')=='true'
    assert pg.evaluate("getComputedStyle(document.querySelector('.rail')).backgroundColor") in ('rgb(10, 12, 14)',), 'the menu must stay dark in the dark theme'
    # DESIGN: a switch that is on is the writing's colour in both themes, never the orange.
    sw_dark=pg.evaluate("(() => { const el = [...document.querySelectorAll('.switch')].find((e) => e.checked); return el ? getComputedStyle(el).backgroundColor : null; })()")
    pg.click('#setTheme [data-v="light"]'); pg.wait_for_timeout(300); back=look()
    assert back['theme']=='light' and back['bg']=='rgb(250, 249, 246)' and back['stored']=='light', back
    design=pg.evaluate("(() => { const root = getComputedStyle(document.documentElement), on = [...document.querySelectorAll('.switch')].find((e) => e.checked), off = [...document.querySelectorAll('.switch')].find((e) => !e.checked); return { signal: root.getPropertyValue('--signal').trim(), face: getComputedStyle(document.body).fontFamily, fetched: [...document.querySelectorAll('link[href], script[src]')].map((e) => e.href || e.src).filter((u) => !u.startsWith(location.origin)), on: on && getComputedStyle(on).backgroundColor, off: off && getComputedStyle(off).backgroundColor }; })()")
    print('DESIGN values:', design, '| switch on, dark:', sw_dark)
    assert pg.evaluate("Object.values(window.__rtt.map.gl.getPadding()).every((v) => v === 0)"), 'with no run on, nothing is counted as lying over the map'
    assert design['signal']=='#ff5500' and 'Inter' not in design['face'] and design['face'].startswith('-apple-system'), design
    assert design['fetched']==[], 'nothing the page is drawn with comes from another server: %s' % design['fetched']
    assert design['on']=='rgb(17, 19, 21)' and design['off']=='rgb(124, 130, 139)' and sw_dark=='rgb(245, 246, 248)', (design, sw_dark)
    print('THEME back to bright:', back['theme'], back['map'])
    pg.evaluate("window.__rtt.navigate('settings')"); pg.wait_for_timeout(300); pg.click('#setLang [data-v="he"]'); pg.wait_for_timeout(300)
    print('HEBREW: dir:', pg.evaluate('document.documentElement.dir'), '| stored:', pg.evaluate('JSON.parse(localStorage.getItem("rtt-settings")).language'), '| settings title:', pg.text_content('#settings .page-title'), '| hint:', (pg.text_content('#langHint') or '')[:40])
    pg.click('#settingsBack'); pg.wait_for_timeout(200); pg.evaluate("window.__rtt.navigate('run')"); pg.wait_for_timeout(600)
    pg.click('#goBtn'); pg.wait_for_selector('#resultsView:not([hidden]) .card', timeout=40000); pg.wait_for_timeout(400)
    print('HEBREW cards:', pg.eval_on_selector_all('.card .card-name','e=>e.map(x=>x.textContent)'), '| go:', pg.text_content('#resultsNote')[:30])
    # Route names by place: the whole name is Hebrew, with the place as the map writes it locally (no English joining word left).
    he_cards=pg.eval_on_selector_all('.card .card-name','e=>e.map(x=>x.textContent)')
    he_local=pg.evaluate("window.__rtt.state.routes.map(r=>[r.name, r.nameLocal||null])")
    print('HEBREW names by place (English, as written locally):', he_local)
    assert all(re.search('[\u0590-\u05FF]', c) and not re.search(r'(and back|[Ll]oop|Along|Through|Out & back| past | to )', c) for c in he_cards), ('a route name is left half in English', he_cards)
    assert all(not re.search('[\u0590-\u05FF]', n) for n,_ in he_local), ('the English name of a route must be readable without Hebrew', he_local)
    left = pg.evaluate("(() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const p = n.parentElement; if (!p || ['SCRIPT','STYLE'].includes(p.tagName) || p.closest('#terms,#install,.maplibregl-ctrl,#voiceList,#voiceDiagList')) continue; const v = n.nodeValue.replace(/\\s+/g,' ').trim(); if (/^[\\x00-\\x7F\u00a9\u00b7\u2013\u2019\u2026\u2192]*$/.test(v) && /[A-Za-z]{3,}/.test(v) && !/^(RunTheTown|English|DEMO.*|[0-9a-f]{8}|Your location|Oak Street.*|Elm Street.*|.*Avenue.*|Central .*|Riverside.*|Test Hotel|Uri Kedem)$/.test(v)) out.push(v.slice(0,60)); } return [...new Set(out)]; })()")
    print('HEBREW left in English:', left)
    n_spoken = len(spoken(pg)); open_route(pg); pg.click('#demoRunBtn'); pg.wait_for_timeout(2500)
    print('HEBREW run: banner:', pg.text_content('#navText'), '| stats label:', pg.text_content('#statLeftLabel'), '| said:', [s['text'] + '/' + s['lang'] for s in spoken(pg)[n_spoken:n_spoken+3]])
    pg.click('#endBtn'); pg.click('#endBtn'); pg.wait_for_timeout(400); print('HEBREW finish:', pg.text_content('#finishTitle'), '|', pg.text_content('#finishSub')); pg.click('#finishDone'); pg.wait_for_timeout(300)
    pg.evaluate("window.__rtt.navigate('settings')"); pg.wait_for_timeout(300); pg.click('#setLang [data-v="en"]'); pg.wait_for_timeout(300)
    print('BACK TO ENGLISH: dir:', pg.evaluate('document.documentElement.dir'), '| title:', pg.text_content('#settings .page-title'), '| splits:', pg.text_content('#setSplits >> xpath=.. >> b') if False else pg.evaluate("document.querySelector('#setSplits').closest('label').querySelector('b').textContent"), '| cards:', pg.eval_on_selector_all('.card .card-name','e=>e.map(x=>x.textContent)')[:1])
    en_cards=pg.eval_on_selector_all('.card .card-name','e=>e.map(x=>x.textContent)')
    assert en_cards==[n for n,_ in he_local], ('back in English every card shows its English name again', en_cards, he_local)
    pg.click('#settingsBack'); pg.wait_for_timeout(200)
    # desktop look
    pg.set_viewport_size({'width':1280,'height':800}); pg.wait_for_timeout(400); pg.screenshot(path=f'{S}/nav-5-desktop.png')
    # COVER: a still picture, no video, no blurred copy. On a wide screen the runners (the side view, with the sky above
    # and the paving below drawn on so the picture is square) are shown across the panel at their own proportions, up to
    # the map's diagonal, never enlarged; the sky is behind the headline and the runners' heads come beneath the writing.
    # In a window as wide as a computer's the picture covers the panel from top to bottom by itself: no colour blocks.
    # A phone has an upright picture of its own that starts at the very top of the page, its sky behind the words.
    pg.evaluate("window.__rtt.navigate('home')"); pg.wait_for_timeout(400)
    cover=pg.evaluate("(() => { const s=document.querySelector('.hero-shot'), r=s.getBoundingClientRect(), p=document.querySelector('.hero-photo').getBoundingClientRect(), c=document.querySelector('.hero-copy h1').getBoundingClientRect(); return { video: document.querySelectorAll('video').length, shown: r.width/r.height, own: s.naturalWidth/s.naturalHeight, across: r.width/p.width, top: r.top, headline: c.top, blurred: document.querySelectorAll('.hero-fill').length, src: s.currentSrc.split('/').pop().split('.')[0], map: getComputedStyle(document.querySelector('.home-map')).display, natural: s.naturalWidth, width: r.width, edge: p.right - (document.querySelector('.home-map').getBoundingClientRect().left + 0.14*document.querySelector('.home-map').getBoundingClientRect().width), textBottom: document.querySelector('.hero-copy').getBoundingClientRect().bottom, heads: r.top + 0.322*r.height, panelTop: p.top, blurFilter: getComputedStyle(s).filter !== 'none', fades: getComputedStyle(s).maskImage !== 'none' || getComputedStyle(s).webkitMaskImage !== 'none' }; })()")
    print('COVER wide:', {k:(round(v,2) if isinstance(v,float) else v) for k,v in cover.items()})
    assert cover['video']==0, 'the cover still has a video'
    assert abs(cover['shown']-cover['own'])/cover['own']<0.02 and cover['across']>0.98, 'on a wide screen the picture must be whole and in its own proportions'
    assert cover['top']<cover['headline'] and cover['map']=='block' and cover['src']=='cover-runners', 'the sky of the picture is behind the headline, the route beside it'
    assert abs(cover['own']-1)<0.02 and cover['natural']>=1600, 'the wide cover is the square picture: the runners with sky above and paving below'
    assert cover['blurred']==0 and not cover['blurFilter'], 'nothing on the cover is blurred: no blurred copy of the picture, no blur on the picture'
    assert cover['fades'], 'where the picture stops short of the panel its edge fades into the colours beyond: no rectangle edge'
    assert cover['width']<=cover['natural'], 'the picture must not be enlarged beyond its own size (that costs sharpness)'
    assert abs(cover['edge'])<2, 'the picture must run right up to the diagonal line of the map, with no wedge between them'
    assert cover['heads']>=cover['textBottom'], 'the runners come beneath the writing'
    pg.set_viewport_size({'width':1920,'height':1080}); pg.wait_for_timeout(400)
    full=pg.evaluate("(() => { const r=document.querySelector('.hero-shot').getBoundingClientRect(), p=document.querySelector('.hero-photo').getBoundingClientRect(); return { above: r.top - p.top, below: r.bottom - p.bottom, across: r.width/p.width, shown: r.width/r.height, width: r.width, natural: document.querySelector('.hero-shot').naturalWidth }; })()")
    print('COVER full screen:', {k:(round(v,2) if isinstance(v,float) else v) for k,v in full.items()})
    assert full['above']<=0 and full['below']>=0, 'on a computer screen the picture covers the panel from top to bottom: nothing but the picture behind the page'
    assert full['across']>0.98 and abs(full['shown']-1)<0.02 and full['width']<=full['natural'], 'full screen: the picture whole across the panel, in proportion, not enlarged'
    pg.set_viewport_size({'width':390,'height':844}); pg.wait_for_timeout(400)
    phone=pg.evaluate("(() => { const s=document.querySelector('.hero-shot'), r=s.getBoundingClientRect(), h=document.querySelector('.hero-copy h1').getBoundingClientRect(); return { fit: getComputedStyle(s).objectFit, src: s.currentSrc.split('/').pop().split('.')[0], top: r.top, bottom: r.bottom/innerHeight, headline: h.top, upright: s.naturalHeight>s.naturalWidth }; })()")
    print('COVER phone:', phone)
    assert phone['fit']=='cover' and phone['src']=='cover-phone' and phone['upright'], phone
    assert phone['top']<=0 and phone['top']<phone['headline'] and phone['bottom']>=1, 'on a phone the picture runs from the very top of the page to the bottom, behind the words'
    ctx.close()
    # ACCOUNT: the optional sign-in, against the account server on this computer (tests/account-dev-server.mjs: the real
    # worker over a database in memory, a list instead of the mail service). Everywhere above, the server offers no way
    # to sign in and the app is as it was before accounts; here it offers the e-mail code.
    import urllib.request, urllib.error
    PROXY='https://runthetown-proxy.runthetown.workers.dev'; DEV='http://127.0.0.1:8791'
    dev=subprocess.Popen(['node', ROOT+'/tests/account-dev-server.mjs', '8791'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL); dev.stdout.readline()
    def account_route(r):
        q=r.request; H={'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
        if q.method=='OPTIONS': return r.fulfill(status=204, headers=H)
        req=urllib.request.Request(DEV+q.url[len(PROXY):], method=q.method, data=q.post_data_buffer, headers={k:v for k,v in q.headers.items() if k in ('authorization','content-type')})
        try:
            with urllib.request.urlopen(req) as a: r.fulfill(status=a.status, body=a.read(), headers=H)
        except urllib.error.HTTPError as e: r.fulfill(status=e.code, body=e.read(), headers=H)
    sent_code=lambda email: urllib.request.urlopen(DEV+'/__test/code?email='+email).read().decode()
    def phone_page():
        c=b.new_context(viewport={'width':390,'height':844}, geolocation={'latitude':lat0,'longitude':lon0}, permissions=['geolocation'], device_scale_factor=2)
        c.add_init_script(INIT); q=c.new_page(); q.route('**/*', route); q.route(PROXY+'/account**', account_route)
        q.on('pageerror', lambda e: logs.append(f'PAGEERROR (account): {e}'))
        q.goto('http://127.0.0.1:8766/index.html'); q.wait_for_selector('#welcome:not([hidden])', timeout=8000); q.wait_for_timeout(300)
        return c,q
    def sign_in(q, email):
        q.click('#signEmail'); q.fill('#signEmailInput', email); q.click('#signEmailSend'); q.wait_for_selector('#signCodeForm:not([hidden])'); q.wait_for_timeout(200)
        q.fill('#signCodeInput', sent_code(email))
    shown=lambda q: q.evaluate("['signApple','signGoogle','signGoogleWeb','signEmail','signGuest','welcomeBack'].filter(i=>!document.getElementById(i).hidden)")
    on_server=lambda q, path: q.evaluate("(p) => fetch(p, {headers: {Authorization: 'Bearer ' + JSON.parse(localStorage.getItem('rtt-account')).token}}).then(r => r.json())", PROXY+path)
    try:
        # A guest: one tap and the app is as it always was; nothing is stored about an account.
        cg,g=phone_page()
        print('ACCOUNT first open:', g.text_content('#welcomeTitle'), '| offered:', shown(g))
        assert shown(g)==['signEmail','signGuest'], 'the first open offers the ways the server has on (here e-mail) and "Continue as a guest", and no way that is not set up'
        g.screenshot(path=f'{S}/nav-9-welcome.png')
        # On a phone's first open the page wears the cover: its picture, the logo, white writing, the choices low under the thumb.
        w=g.evaluate("(() => { const el = document.getElementById('welcome'), box = (q) => document.querySelector(q).getBoundingClientRect(); return { first: el.classList.contains('first'), ground: getComputedStyle(el).backgroundColor, logo: Math.round(box('.welcome-logo').height), shot: Math.round(box('.welcome-shot').height), title: getComputedStyle(document.getElementById('welcomeTitle')).color, low: box('#signMode').top > innerHeight * 0.4, fits: box('#welcomeSmall').bottom <= innerHeight, guestTall: Math.round(box('#signGuest').height) }; })()")
        print('ACCOUNT welcome on first open:', w)
        assert w['first'] and w['ground']=='rgb(17, 19, 21)' and w['logo']>=40 and w['shot']>300 and w['title']=='rgb(255, 255, 255)' and w['low'] and w['fits'] and w['guestTall']>=44, 'the first open on a phone shows the logo over the cover picture, with the choices low and all of them on the screen'
        g.click('#signGuest'); g.wait_for_timeout(300)
        assert g.is_hidden('#profile') and g.is_hidden('#welcome') and g.is_visible('.mode-card[data-nav="run"]') and g.evaluate("localStorage.getItem('rtt-account')") is None and g.evaluate("JSON.parse(localStorage.getItem('rtt-profile')).skipped")==True, 'a guest goes straight on to the cover: no name is asked, and there is no account'
        g.reload(); g.wait_for_timeout(2300)
        assert g.is_hidden('#welcome') and g.is_hidden('#profile') and g.is_visible('.mode-card[data-nav="run"]'), 'the guest\'s choice is remembered: the first-open page does not come back'
        print('ACCOUNT guest goes straight to the cover, and stays a guest after a reload')
        # Google's own button is asked for in the language of the app: its script is loaded with hl=en or hl=he.
        for lang in ('en','he'):
            gsi=[]
            cq=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2)
            cq.add_init_script(INIT + ("\nlocalStorage.setItem('rtt-settings', JSON.stringify({language:'he'}));" if lang=='he' else ''))
            q=cq.new_page(); q.route('**/*', route); q.route(PROXY+'/account**', account_route)
            q.route(PROXY+'/account/ways', lambda r: r.fulfill(status=200, headers={'content-type':'application/json','access-control-allow-origin':'*'}, body=json.dumps({'email':True,'google':{'web':'test-client','ios':None},'apple':None})))
            q.route('https://accounts.google.com/gsi/client**', lambda r: (gsi.append(r.request.url), r.fulfill(body="window.google={accounts:{id:{initialize(){},renderButton(slot,o){slot.textContent='G '+o.locale;}}}};", content_type='application/javascript')))
            q.goto('http://127.0.0.1:8766/index.html'); q.wait_for_selector('#welcome:not([hidden])', timeout=8000); q.wait_for_timeout(600)
            print('ACCOUNT Google button, app in', lang+':', gsi, '|', q.text_content('#signGoogleWeb'), '| shown:', q.is_visible('#signGoogleWeb'))
            assert len(gsi)==1 and gsi[0].endswith('/gsi/client?hl='+lang) and q.text_content('#signGoogleWeb')=='G '+lang and q.is_visible('#signGoogleWeb'), 'Google\'s button must be asked for in the language of the app'
            cq.close()
        g.evaluate("window.__rtt.navigate('profile')"); g.wait_for_timeout(300)
        assert g.text_content('#accountState')=='Not logged in' and g.is_visible('#accountSignUp') and g.is_visible('#accountSignIn') and not g.is_visible('#accountSignOut'), 'later, the profile page offers the guest to sign up or to log in'
        print('ACCOUNT guest:', g.text_content('#accountState'), '|', g.text_content('#accountNote')[:50])
        cg.close()
        # E-mail and a code: a wrong address, a wrong code, then in.
        c1,p1=phone_page()
        # Sign up and Log in are two choices on the page; the words follow the choice.
        words=lambda q: q.evaluate("({ mode: document.querySelector('#signMode .on').textContent, lead: document.getElementById('welcomeLead').textContent.slice(0, 17), email: document.querySelector('#signEmail span').textContent, button: document.getElementById('signCodeOk').textContent })")
        up=words(p1); p1.click('#signMode [data-v="login"]'); p1.wait_for_timeout(200); inn=words(p1); p1.screenshot(path=f'{S}/nav-9-login.png'); p1.click('#signMode [data-v="signup"]'); p1.wait_for_timeout(200)
        print('ACCOUNT sign up / log in:', up, '|', inn)
        assert up=={'mode':'Sign up','lead':'Create an account','email':'Sign up with e-mail','button':'Sign up'} and inn=={'mode':'Log in','lead':'Welcome back. Log','email':'Log in with e-mail','button':'Log in'}, 'the page says Sign up or Log in, whichever the runner chose'
        p1.click('#signEmail'); p1.fill('#signEmailInput','no address'); p1.click('#signEmailSend'); p1.wait_for_timeout(500)
        assert p1.text_content('#signMsg')=='That does not look like an e-mail address.'
        p1.fill('#signEmailInput','ruth@example.org'); p1.click('#signEmailSend'); p1.wait_for_selector('#signCodeForm:not([hidden])'); p1.wait_for_timeout(200)
        assert 'ruth@example.org' in p1.text_content('#signCodeNote')
        real=sent_code('ruth@example.org'); p1.fill('#signCodeInput','111111' if real!='111111' else '222222'); p1.wait_for_timeout(700)
        assert p1.text_content('#signMsg')=='That code is not right. 4 tries left.', p1.text_content('#signMsg')
        p1.fill('#signCodeInput', real); p1.wait_for_selector('#profile:not([hidden])', timeout=15000); p1.wait_for_timeout(300)
        assert p1.text_content('#profileTitle')=='Welcome to RunTheTown' and 'saved to your account' in p1.text_content('#profileIntro'), 'a new account is asked for a name, and told where it is kept'
        p1.fill('#profileName','Ruth'); p1.click('#profileSave'); p1.wait_for_timeout(900)
        # A run saved on this phone reaches the account.
        p1.evaluate("(async () => { const j = window.__rtt.journal; await j.save({ id: '2026-11-20T06:00:00.000Z-ui0001', time: '2026-11-20T06:00:00.000Z', endedAt: '2026-11-20T06:25:00.000Z', distance: 5000, elapsed: 1500000, pace: 300, finished: true, name: 'Sea loop', type: 'loop', planned: 5000, units: 'km', latlngs: [[32.08,34.78],[32.081,34.781]], track: [[32.08,34.78,0],[32.081,34.781,60]], picture: 'data:image/jpeg;base64,AAAA' }); await window.__rtt.account.runSaved(); })()")
        acct=on_server(p1,'/account'); runs=on_server(p1,'/account/runs')['runs']
        print('ACCOUNT signed in:', acct['account']['email'], '| profile on the server:', acct['profile']['name'], '| runs on the server:', len(runs))
        assert acct['profile']['name']=='Ruth' and len(runs)==1 and not runs[0]['deleted'], 'the name and the run are in the account'
        p1.evaluate("window.__rtt.navigate('profile')"); p1.wait_for_timeout(300)
        assert p1.text_content('#accountState')=='Logged in as ruth@example.org' and p1.is_visible('#accountSignOut') and not p1.is_visible('#accountSignIn') and not p1.is_visible('#accountSignUp')
        # Logging out and deleting: the two ways of logging out side by side, deleting on a line of its own.
        row=p1.evaluate("(() => { const r = document.getElementById('accountSignedRow'), y = (id) => Math.round(document.getElementById(id).getBoundingClientRect().top); const d = document.getElementById('accountDelete').getBoundingClientRect(); return { narrow: d.width < r.clientWidth / 2 && d.right <= r.getBoundingClientRect().right, out: y('accountSignOut'), all: y('accountSignOutAll'), del: y('accountDelete') }; })()")
        print('ACCOUNT the links:', row)
        assert row['narrow'] and row['out']==row['all'] and row['del'] - row['out'] >= 44, 'Delete my account sits on its own line, a finger\'s height from logging out, and only its words are the button'
        # "Where locals run": a heading of its own, one short line, and a switch a logged-in runner can use.
        p1.evaluate("window.__rtt.navigate('settings')"); p1.wait_for_timeout(300)
        loc=p1.evaluate("(() => { const i = document.getElementById('setLocals'), row = i.closest('.set-row'); return { head: row.previousElementSibling.textContent, title: row.querySelector('b').textContent, line: row.querySelector('small').textContent, off: i.disabled, on: i.checked, lines: Math.round(row.querySelector('small').getBoundingClientRect().height / 18.2) }; })()")
        print('LOCALS in Settings, logged in:', loc)
        assert loc=={'head':'Where locals run','title':'Add my runs to the count','line':'No name, and never a run\u2019s first and last 300 m.','off':False,'on':False,'lines':1}, loc
        p1.evaluate("document.getElementById('settings').hidden = true")
        p1.evaluate("document.getElementById('accountBox').scrollIntoView()"); p1.screenshot(path=f'{S}/nav-9-account.png'); p1.click('#profileBack')
        # SHARE: a signed-in runner shares a run live by a link (the phone's share sheet); whoever opens the link sees
        # the run on the map with no sign-up asked, follows it, and is told when it is finished.
        p1.evaluate("window.__rtt.navigate('run')"); p1.wait_for_timeout(400)
        p1.evaluate(f"window.__rtt.setStart({lat0}, {lon0}, 'Test start')"); p1.wait_for_timeout(600)
        p1.click('#goBtn'); p1.wait_for_selector('.card', timeout=90000); p1.wait_for_timeout(600)
        p1.click('.card'); p1.wait_for_timeout(300)
        if not p1.is_visible('#routeAsk'): p1.click('.card.on'); p1.wait_for_timeout(300)
        rp=p1.evaluate('window.__rtt.state.routes[window.__rtt.state.selected].latlngs'); c1.set_geolocation({'latitude':rp[0][0],'longitude':rp[0][1],'accuracy':5})
        p1.click('#startRunBtn'); p1.wait_for_timeout(300); p1.click('#countdown'); p1.wait_for_selector('#navView:not([hidden])', timeout=8000); p1.wait_for_timeout(1200)
        assert p1.is_visible('#shareLiveBtn') and p1.text_content('#shareLiveBtn').strip()=='Share live', 'a real run offers to share it'
        widths=p1.evaluate("['homeBtn','shareLiveBtn'].map((id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })"); print('SHARE the row: way home, share:', widths)
        assert widths[0][0] > widths[1][0] * 1.4 and widths[0][1]==44 and widths[1][1]==44, 'the way home is the wider button and stays on one line'
        p1.evaluate("(() => { window.__sharedLink = null; navigator.share = async (d) => { window.__sharedLink = d.url; }; })()")
        p1.click('#shareLiveBtn'); p1.wait_for_timeout(300)
        card=p1.text_content('#shareAsk')
        assert 'Share this run live' in card and 'You are shown as Ruth.' in card and 'two hours' in card and 'erased' in card, card  # told before anything leaves the phone
        p1.screenshot(path=f'{S}/nav-9-share.png')
        p1.click('#shareAskGo'); p1.wait_for_function('window.__sharedLink', timeout=8000)
        link=p1.evaluate('window.__sharedLink'); print('SHARE link:', link[:38]+'…', '| button:', p1.text_content('#shareLiveBtn').strip())
        assert re.match(r'^https://runthetown\.app/\?live=[A-Za-z0-9_-]{24}$', link) and p1.text_content('#shareLiveBtn').strip()=='Sharing live' and p1.is_hidden('#shareAsk'), link
        for k in range(1, 7): c1.set_geolocation({'latitude':rp[min(k, len(rp)-1)][0],'longitude':rp[min(k, len(rp)-1)][1],'accuracy':5}); p1.wait_for_timeout(250)
        mark=p1.evaluate("getComputedStyle(document.querySelector('#shareLiveBtn .share-mark')).backgroundColor")
        assert mark=='rgb(255, 85, 0)', ('while a run is shared its mark is the orange (Uri, Dec 7, 2026)', mark)
        dead=lambda r, rq: r.abort() if rq.method=='PUT' else r.fallback()
        p1.route(PROXY+'/account/live/**', dead)
        p1.click('#pauseBtn'); p1.wait_for_function("document.getElementById('shareLiveBtn').textContent.trim() === 'Sharing: no signal'", timeout=20000)
        quiet=p1.evaluate("[document.getElementById('shareLiveBtn').className, getComputedStyle(document.querySelector('#shareLiveBtn .share-mark')).backgroundColor]"); print('SHARE no signal:', quiet)
        assert 'quiet' in quiet[0] and quiet[1]=='rgba(0, 0, 0, 0)', 'two reports that did not get through: the button says so and its mark empties'
        p1.unroute(PROXY+'/account/live/**', dead)
        p1.click('#pauseBtn'); p1.wait_for_function("document.getElementById('shareLiveBtn').textContent.trim() === 'Sharing live'", timeout=20000)
        cv=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2)
        cv.add_init_script(INIT); v=cv.new_page(); v.route('**/*', route); v.route(PROXY+'/live/**', account_route)
        v.on('pageerror', lambda e: logs.append(f'PAGEERROR (share): {e}'))
        v.goto('http://127.0.0.1:8766/index.html?live='+link.split('live=')[1]); v.wait_for_function("document.getElementById('liveTitle').textContent.includes('Ruth')", timeout=10000); v.wait_for_timeout(1500)
        seen=v.evaluate("({ title: document.getElementById('liveTitle').textContent, sub: document.getElementById('liveSub').textContent, dot: document.getElementById('liveDot').className, label: document.getElementById('liveDistLabel').textContent, welcome: !document.getElementById('welcome').hidden, planner: getComputedStyle(document.getElementById('sheet')).display, me: document.querySelectorAll('.user-dot').length })")
        print('SHARE the contact sees:', seen)
        assert seen['title']=='Ruth is running' and seen['dot']=='live-dot running' and seen['label']=='km so far' and seen['me']==1, seen
        assert not seen['welcome'] and seen['planner']=='none', 'whoever follows a run is not asked to sign up, and sees no planner'
        v.screenshot(path=f'{S}/nav-9-share-view.png')
        # The run ends: the link says finished (asked again at once when the page comes back to the front).
        p1.click('#endBtn'); p1.wait_for_timeout(200); p1.click('#endBtn'); p1.wait_for_selector('#navFinish:not([hidden])', timeout=5000); p1.wait_for_timeout(800)
        v.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        v.wait_for_function("document.getElementById('liveTitle').textContent === 'Ruth finished the run'", timeout=15000)
        done=v.evaluate("({ sub: document.getElementById('liveSub').textContent, label: document.getElementById('liveDistLabel').textContent, dot: document.getElementById('liveDot').className })")
        print('SHARE after the end:', done, '| runner button:', p1.text_content('#shareLiveBtn').strip())
        assert done['label']=='km in all' and done['dot']=='live-dot finished' and done['sub'].startswith('Finished at') and 'two hours' in done['sub'], done
        assert p1.text_content('#shareLiveBtn').strip()=='Share live', 'the ended run is no longer said to be shared'
        # A link that never was (or was erased): only the card that says so.
        v.goto('http://127.0.0.1:8766/index.html?live='+'x'*24); v.wait_for_selector('#liveGone:not([hidden])', timeout=10000)
        assert v.text_content('#liveGoneTitle')=='This run is no longer shared' and v.is_hidden('#liveView .nav-bottom')
        cv.close()
        p1.click('#finishDelete'); p1.wait_for_timeout(250); p1.click('#finishDelete'); p1.wait_for_timeout(600)
        if p1.is_visible('#finishDone'): p1.click('#finishDone'); p1.wait_for_timeout(300)
        assert p1.is_hidden('#navView'), 'the shared run is left like any other'
        # A second phone, the same address. A second code at once is refused in plain words; a minute later it is sent,
        # and the name and the run arrive on that phone.
        c2,p2=phone_page()
        p2.click('#signMode [data-v="login"]'); p2.wait_for_timeout(200)
        p2.click('#signEmail'); p2.fill('#signEmailInput','ruth@example.org'); p2.click('#signEmailSend'); p2.wait_for_timeout(600)
        assert p2.text_content('#signMsg')=='Too many tries. Try again in a minute.', p2.text_content('#signMsg')
        urllib.request.urlopen(DEV+'/__test/clock?add=120000').read()
        p2.click('#signEmailSend'); p2.wait_for_selector('#signCodeForm:not([hidden])'); p2.wait_for_timeout(200)
        p2.fill('#signCodeInput', sent_code('ruth@example.org')); p2.wait_for_selector('#welcome', state='hidden', timeout=15000); p2.wait_for_timeout(600)
        got=p2.evaluate("(async () => ({ name: JSON.parse(localStorage.getItem('rtt-profile')).name, rail: document.getElementById('railName').textContent, runs: (await window.__rtt.journal.list()).map(r => r.name), profilePage: !document.getElementById('profile').hidden }))()")
        print('ACCOUNT second phone:', got, '| said:', p2.text_content('#toast') if p2.query_selector('#toast') else None)
        assert got['name']=='Ruth' and got['rail']=='Ruth' and got['runs']==['Sea loop'] and not got['profilePage'], 'the second phone has the name and the run, and is not asked for a name again'
        # The run deleted on the second phone goes from the first; a new name on the first reaches the second.
        p2.evaluate("(async () => { await window.__rtt.journal.remove('2026-11-20T06:00:00.000Z-ui0001'); await window.__rtt.account.runDeleted('2026-11-20T06:00:00.000Z-ui0001'); })()")
        p1.evaluate("window.__rtt.navigate('profile')"); p1.wait_for_timeout(200); p1.fill('#profileName','Ruth B'); p1.click('#profileSave'); p1.wait_for_timeout(900)
        p1.evaluate("window.__rtt.account.sync()"); p1.wait_for_timeout(700); p2.evaluate("window.__rtt.account.sync()"); p2.wait_for_timeout(700)
        both=[q.evaluate("(async () => ({ runs: (await window.__rtt.journal.list()).length, rail: document.getElementById('railName').textContent }))()") for q in (p1,p2)]
        print('ACCOUNT both phones after a delete and a new name:', both)
        assert both[0]=={'runs':0,'rail':'Ruth B'} and both[1]=={'runs':0,'rail':'Ruth B'}, 'the two phones agree: the run is gone from both and both show the new name'
        # Signing out: a guest again, the profile stays on the phone.
        p2.evaluate("window.__rtt.navigate('profile')"); p2.wait_for_timeout(300); p2.click('#accountSignOut'); p2.wait_for_timeout(600)
        assert p2.text_content('#accountState')=='Not logged in' and p2.input_value('#profileName')=='Ruth B' and p2.evaluate("localStorage.getItem('rtt-account')") is None, 'signed out: a guest with the profile still on the phone'
        # Deleting the account: asked twice, then gone from the server; the phone is a guest.
        p1.evaluate("window.__rtt.navigate('profile')"); p1.wait_for_timeout(300)
        token=p1.evaluate("JSON.parse(localStorage.getItem('rtt-account')).token")
        p1.click('#accountDelete'); p1.wait_for_timeout(200)
        assert p1.text_content('#accountDelete')=='Tap again to delete your account' and 'from our server' in p1.text_content('#accountNote') and p1.evaluate("!!localStorage.getItem('rtt-account')"), 'the first tap only asks'
        p1.click('#accountDelete'); p1.wait_for_timeout(900)
        gone=p1.evaluate("(a) => fetch(a[0], {headers: {Authorization: 'Bearer ' + a[1]}}).then(r => r.status)", [PROXY+'/account', token])
        print('ACCOUNT deleted:', p1.text_content('#accountState'), '| the old key on the server:', gone)
        assert gone==401 and p1.text_content('#accountState')=='Not logged in' and p1.input_value('#profileName')=='Ruth B', 'the account is gone from the server; the phone is a guest and keeps its profile'
        # In Hebrew the sign-in page has no English left on it (the names of Apple and Google excepted).
        p1.click('#accountSignIn'); p1.wait_for_timeout(300)
        assert shown(p1)==['signEmail','welcomeBack'] and p1.text_content('#welcomeTitle')=='Log in' and p1.text_content('#signMode .on')=='Log in', 'from the profile page, Log in opens the page on Log in, with a way back and no guest button'
        assert not p1.evaluate("document.getElementById('welcome').classList.contains('first')") and p1.is_hidden('.welcome-logo') and p1.is_hidden('.welcome-shot'), 'opened from the profile, the page is the plain page (no picture)'
        p1.evaluate("window.__rtt.setLanguage('he'); window.__rtt.applyLanguage()"); p1.wait_for_timeout(300)
        english=p1.evaluate("[...document.querySelectorAll('#welcome *')].filter(e => e.children.length === 0 && e.offsetParent && /[A-Za-z]{3,}/.test(e.textContent) && !/Apple|Google|RunTheTown/.test(e.textContent)).map(e => e.textContent.trim())")
        print('ACCOUNT Hebrew sign-in page, left in English:', english)
        assert english==[], english
        c1.close(); c2.close()
    finally:
        dev.terminate()
    # HOTELS: a hotel proves it is the hotel before it gets a card (runthetown.app/hotels leads to ?hotels), and a guest
    # who scans the card's code gets routes from the door at once, with no sign-up page. Against the server on this
    # computer (the real worker; a stand-in says which hotel the map shows at the door).
    dev=subprocess.Popen(['node', ROOT+'/tests/account-dev-server.mjs', '8791'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL); dev.stdout.readline()
    try:
        test=lambda path: urllib.request.urlopen(DEV+path).read().decode()
        def hotel_page(query):
            c=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2)
            c.add_init_script(INIT); q=c.new_page(); q.route('**/*', route); q.route(PROXY+'/hotels/**', account_route)
            q.on('pageerror', lambda e: logs.append(f'PAGEERROR (hotels): {e}'))
            q.goto('http://127.0.0.1:8766/index.html'+query); q.wait_for_timeout(900)
            return c,q
        def ask(q, name, email):
            q.fill('#hotelName', name); q.click('#hotelDoorInput'); q.keyboard.type('Central Stadium', delay=20)
            q.wait_for_selector('#hotelDoorResults li[role=option]', timeout=10000); q.wait_for_timeout(400); q.click('#hotelDoorResults li[role=option]'); q.wait_for_timeout(300)
            q.fill('#hotelEmail', email); q.click('#hotelSend'); q.wait_for_selector('#hotelCodeBox:not([hidden])', timeout=8000); q.wait_for_timeout(200)
        ch,h=hotel_page('?hotels')
        assert h.is_visible('#hotels') and h.is_hidden('#welcome') and h.is_hidden('#hotelCardBox'), 'a hotel is not asked to sign up, and no card is shown before it has proved itself'
        h.click('#hotelSend'); h.wait_for_timeout(300)
        assert h.text_content('#hotelMsg')=='Fill in the hotel name and choose its address first.' and h.is_hidden('#hotelCodeBox')
        empty=h.evaluate("(() => { const m = document.getElementById('hotelMsg').getBoundingClientRect(), n = document.getElementById('hotelName'); return { focus: document.activeElement.id, marked: n.getAttribute('aria-invalid'), door: document.getElementById('hotelDoorSearch').classList.contains('missing'), seen: m.top > 60 && m.bottom < innerHeight, under: m.top >= n.getBoundingClientRect().bottom }; })()")
        print('HOTELS nothing filled in:', empty)
        assert empty=={'focus':'hotelName','marked':'true','door':True,'seen':True,'under':True}, 'an empty form leads to the first missing field, marks what is missing and says so there, in view'
        # A hotel whose address is at its own website, as the map lists it: verified by itself, the card at once.
        test('/__test/map?site=https://www.grandtest.example/')
        ask(h, 'Grand Test Hotel', 'desk@grandtest.example')
        assert 'desk@grandtest.example' in h.text_content('#hotelCodeNote') and h.is_hidden('#hotelMailBox') and h.get_attribute('#hotelCode','class')=='code-input', 'the code step is the sign-up step: the code box takes the address\'s place'
        assert h.evaluate("[...document.querySelectorAll('#hotels .primary')].filter((e) => e.getClientRects().length).map((e) => e.id)")==['hotelConfirm'], 'one orange button on the page'
        h.click('#hotelOther'); h.wait_for_timeout(200)
        assert h.is_visible('#hotelMailBox') and h.is_hidden('#hotelCodeBox') and h.evaluate("document.activeElement.id")=='hotelEmail', '"Use another address" leads back to the address'
        h.click('#hotelSend'); h.wait_for_selector('#hotelCodeBox:not([hidden])', timeout=8000); h.wait_for_timeout(200)
        # The sixth digit sends the code: nothing else is tapped.
        h.fill('#hotelCode', '000000' if test('/__test/code?email=desk@grandtest.example')!='000000' else '111111'); h.wait_for_timeout(700)
        assert h.text_content('#hotelMsg')=='That code is not right. 4 tries left.' and h.is_hidden('#hotelCardBox'), h.text_content('#hotelMsg')
        h.fill('#hotelCode', test('/__test/code?email=desk@grandtest.example')); h.wait_for_selector('#hotelCardBox:not([hidden])', timeout=8000); h.wait_for_timeout(300)
        hl=h.get_attribute('#hotelTry','href'); mods=h.evaluate("(document.querySelector('#hotelQr path').getAttribute('d').match(/M/g) || []).length")
        print('HOTELS verified by its own address:', h.text_content('#hotelState'), '| card:', h.text_content('#hotelCardName'), '| link:', hl, '| dark modules:', mods)
        assert re.match(r'^https://runthetown\.app/\?hotel=[A-Za-z0-9]{10}$', hl) and h.text_content('#hotelCardName')=='Grand Test Hotel' and h.is_hidden('#hotelForm') and mods > 150, hl
        assert h.text_content('#hotelState').startswith('Verified:')
        page=h.evaluate("({ pitch: document.getElementById('hotelPitch').hidden, box: getComputedStyle(document.getElementById('hotelState')).backgroundColor, shadow: getComputedStyle(document.getElementById('hotelCard')).boxShadow, buttons: [...document.querySelectorAll('#hotelCardBox button, #hotelCardBox a')].map((e) => e.id + ':' + e.className), row: new Set(['hotelDownload','hotelCopy','hotelTry'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top))).size })")
        print('HOTELS card page:', page)
        assert page=={'pitch':True,'box':'rgba(0, 0, 0, 0)','shadow':'none','buttons':['hotelPrint:primary','hotelDownload:link','hotelCopy:link','hotelTry:link'],'row':1}, 'the card page: no introduction left, a plain status line, no shadow on the page, one button and one row of three links'
        h.screenshot(path=f'{S}/nav-9-hotels.png')
        own=re.search(r'https://runthetown\.app/(\?hotels=\S+)', test('/__test/mail?email=desk@grandtest.example')).group(1)
        # The link in the hotel's e-mail opens its card again another day.
        c2h,h2=hotel_page(own); h2.wait_for_selector('#hotelCardBox:not([hidden])', timeout=8000)
        assert h2.text_content('#hotelCardName')=='Grand Test Hotel' and h2.get_attribute('#hotelTry','href')==hl and h2.is_hidden('#hotelForm'), 'the e-mailed link opens the same card'
        c2h.close()
        # The guest: the link the code holds.
        cg,g=hotel_page(hl.replace('https://runthetown.app/', ''))
        g.wait_for_selector('.card', timeout=90000); g.wait_for_timeout(600)
        guest=g.evaluate("({ welcome: !document.getElementById('welcome').hidden, start: document.getElementById('startLine').textContent, cards: document.querySelectorAll('.card').length, km: window.__rtt.state.distanceKm })")
        print('HOTELS guest after the scan:', guest)
        assert not guest['welcome'] and 'Grand Test Hotel' in guest['start'] and guest['cards']>=1 and guest['km']==5, guest
        cg.close()
        # A code that is no approved hotel's: the guest stays on the cover, told so.
        cb,bad=hotel_page('?hotel=NoSuchHotel1'); bad.wait_for_timeout(1200)
        assert bad.text_content('#toast')=='This hotel code is not active.' and bad.evaluate('document.body.dataset.view')=='home', bad.text_content('#toast')
        cb.close()
        # A hotel that cannot prove itself (a free mail address): no card; the owner is written to, and decides on a page.
        test('/__test/clock?add=120000')
        c3h,h3=hotel_page('?hotels'); ask(h3, 'Sea Test Inn', 'seatestinn@gmail.com')
        h3.fill('#hotelCode', test('/__test/code?email=seatestinn@gmail.com')); h3.wait_for_function("!document.getElementById('hotelState').hidden", timeout=8000)
        said=h3.text_content('#hotelState'); print('HOTELS not verified by itself:', said)
        assert said.startswith('Thank you. Your address is not at the hotel') and 'seatestinn@gmail.com' in said and h3.is_hidden('#hotelCardBox') and h3.is_hidden('#hotelForm') and h3.is_hidden('#hotelPitch') and h3.evaluate("document.activeElement.id")=='hotelState', said
        to_owner=test('/__test/mail?email=owner@example.org'); decide=re.search(r'(/hotels/decide\?\S+)', to_owner).group(1)
        assert 'Sea Test Inn' in to_owner and 'seatestinn@gmail.com' in to_owner
        page=urllib.request.urlopen(DEV+decide).read().decode()
        assert 'Approve' in page and 'Decline' in page and 'Sea Test Inn' in page
        import urllib.parse
        qs=dict(urllib.parse.parse_qsl(decide.split('?',1)[1]))
        done=urllib.request.urlopen(urllib.request.Request(DEV+'/hotels/decide', data=urllib.parse.urlencode({**qs,'ok':'1'}).encode(), method='POST')).read().decode()
        own3=re.search(r'https://runthetown\.app/(\?hotels=\S+)', test('/__test/mail?email=seatestinn@gmail.com')).group(1)
        c4h,h4=hotel_page(own3); h4.wait_for_selector('#hotelCardBox:not([hidden])', timeout=8000)
        print('HOTELS approved by the owner:', 'is approved' in done, '| its card:', h4.text_content('#hotelCardName'))
        assert 'is approved' in done and h4.text_content('#hotelCardName')=='Sea Test Inn'
        c4h.close(); c3h.close(); ch.close()
    finally:
        dev.terminate()
    # ACCESS: easy to read, easy to tap, and usable with a keyboard or a screen reader (Nov 25, 2026). A fresh phone,
    # no account server: the first open is the cover, and the profile page is opened from the menu.
    ca=b.new_context(viewport={'width':390,'height':844}, geolocation={'latitude':lat0,'longitude':lon0}, permissions=['geolocation'], device_scale_factor=2)
    ca.add_init_script(INIT); a=ca.new_page(); a.route('**/*', route); a.on('pageerror', lambda e: logs.append(f'PAGEERROR (access): {e}'))
    a.goto('http://127.0.0.1:8766/index.html'); a.wait_for_timeout(600)
    # Contrast of a text against the first solid background behind it (WCAG), with its size and weight.
    CONTRAST="""(sels) => { const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1]; };
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
      const behind = (el) => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3] >= 1) return c; } return [255, 255, 255, 1]; };
      return sels.map((s) => { const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length); if (!el) return [s, null, 0, 0]; const cs = getComputedStyle(el), x = lum(parse(cs.color)), y = lum(behind(el));
        return [s, Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100, parseFloat(cs.fontSize), Number(cs.fontWeight)]; }); }"""
    SIZES="(sels) => sels.map((s) => { const el = [...document.querySelectorAll(s)].find((e) => e.getClientRects().length); if (!el) return [s, null]; const r = el.getBoundingClientRect(); return [s, Math.round(Math.min(r.width, r.height))]; })"
    def readable(sels, where):
        got=a.evaluate(CONTRAST, sels); print(f'ACCESS contrast, {where}:', got)
        for s,ratio,size,weight in got:
            assert ratio is not None, f'{where}: {s} is not on the screen'
            # Large bold writing (18.66px and up) may be 3 to 1; anything smaller needs 4.5 to 1.
            assert ratio >= (3 if size >= 18.66 and weight >= 700 else 4.5), f'{where}: {s} is too faint to read: {ratio} to 1 at {size}px'
    def tappable(sels, least, where):
        got=a.evaluate(SIZES, sels); print(f'ACCESS sizes, {where}:', got)
        for s,size in got: assert size is not None and size >= least, f'{where}: {s} is {size} points, too small for a thumb (at least {least})'
    # Only the open layer can be reached: with the profile page open that is the page, and its name has the focus.
    a.wait_for_timeout(400); a.evaluate("window.__rtt.navigate('profile')"); a.wait_for_timeout(300)
    reach=lambda: a.evaluate("[...document.body.children].filter(e => !e.inert && !e.hidden && !['SCRIPT'].includes(e.tagName) && !['toast','status','liveSay','drawerBackdrop'].includes(e.id) && getComputedStyle(e).display !== 'none').map(e => e.id)")
    print('ACCESS profile page, in reach:', reach(), '| focus on:', a.evaluate("document.activeElement.id"))
    assert reach()==['profile'] and a.evaluate("document.activeElement.id")=='profileTitle' and a.get_attribute('#profileTitle','role')=='heading', 'with the profile page open, nothing behind it can be reached, and a screen reader starts at its name'
    tappable(['#profileSave','#photoPick'], 44, 'profile'); readable(['.photo-row small','#profileSave'], 'profile')
    a.fill('#profileName','Dana'); a.click('#profileSave'); a.wait_for_timeout(400)
    # Good news is a dark box, and it is read out; red is for problems.
    note=a.evaluate("(() => { const t = document.getElementById('toast'); return { text: t.textContent, error: t.classList.contains('error'), bg: getComputedStyle(t).backgroundColor, said: document.getElementById('liveSay').textContent }; })()")
    print('ACCESS message:', note)
    assert note['text'].startswith('Welcome, Dana') and not note['error'] and note['bg']=='rgb(17, 19, 21)' and note['said']==note['text'], 'a welcome is not shown as an error, and a screen reader hears it'
    assert reach()==['home'] and a.evaluate("document.getElementById('rail').inert"), 'on the cover, the map screen behind it and the closed menu are out of reach'
    a.click('#homeMenu'); a.wait_for_timeout(300)
    assert reach()==['rail'] and a.get_attribute('#homeMenu','aria-expanded')=='true', 'with the menu open, only the menu is in reach, and its button says it is open'
    a.keyboard.press('Escape'); a.wait_for_timeout(300); assert a.get_attribute('#homeMenu','aria-expanded')=='false'
    a.click('.mode-card[data-nav="run"]'); a.wait_for_function("!!window.__rtt.state.start", timeout=10000); a.wait_for_timeout(500)
    ca.set_offline(True); a.click('#offlineBtn'); a.wait_for_timeout(200); ca.set_offline(False)
    bad=a.evaluate("(() => { const t = document.getElementById('toast'); return { text: t.textContent, error: t.classList.contains('error') }; })()"); print('ACCESS problem message:', bad)
    assert bad['error'] and bad['text'].startswith('You are offline'), 'a message that reports a problem keeps the red box'
    readable(['#goBtn','#startLine'], 'planner')
    assert a.is_hidden('#distanceHint') and a.query_selector('#landscapeHint') is None and a.evaluate("getComputedStyle(document.getElementById('runStyleLabel')).position")=='absolute', 'the planner says each thing once: the range comes with the message when a number is outside it, and the question over the three ways to run is for a screen reader'
    tappable(['#appMenu','#mapBack','#landscape button','#terrain button','#goBtn','#runStyle button'], 44, 'planner'); tappable(['#planBy button'], 36, 'planner switch')
    assert a.get_attribute('#terrain','aria-labelledby')=='terrainLabel' and a.get_attribute('#runStyle','aria-labelledby')=='runStyleLabel', 'a group of choices carries its question for a screen reader'
    # DISTILL: the three ways to run are one row, the chosen one's words under it; "Find my routes" stays at the foot of the sheet.
    row=a.evaluate("(() => { const bs = [...document.querySelectorAll('#runStyle button')], box = document.getElementById('runStyle').getBoundingClientRect(), on = document.querySelector('#runStyle button.on small').getBoundingClientRect(); return { names: bs.map((b) => b.querySelector('b').textContent), tops: new Set(bs.map((b) => Math.round(b.getBoundingClientRect().top))).size, seen: bs.map((b) => getComputedStyle(b.querySelector('small')).opacity), wordsUnderRow: on.top >= box.bottom && on.height > 0, wordsInName: bs.every((b) => b.textContent.length > 20) }; })()")
    print('DISTILL run styles:', row)
    assert row['names']==['Streets','Laps','One way'] and row['tops']==1 and row['seen']==['1','0','0'] and row['wordsUnderRow'] and row['wordsInName'], 'the three ways to run are one row; only the chosen one shows its words, under the row, and each keeps its words for a screen reader'
    foot=a.evaluate("(() => { const sh = document.getElementById('sheet'), go = document.getElementById('goBtn'), inView = () => { const g = go.getBoundingClientRect(), s = sh.getBoundingClientRect(); return g.top >= s.top && g.bottom <= Math.min(s.bottom, innerHeight) + 1; }; sh.scrollTop = 0; const res = { scrolls: sh.scrollHeight > sh.clientHeight + 60, atTop: inView() }; sh.scrollTop = sh.scrollHeight / 2; res.midway = inView(); sh.scrollTop = sh.scrollHeight; res.atEnd = inView(); const off = document.getElementById('offlineBtn').getBoundingClientRect(), g = go.getBoundingClientRect(); res.offlineAbove = off.height === 0 || off.bottom <= g.top; sh.scrollTop = 0; return res; })()")
    print('DISTILL main button at the foot of the sheet:', foot)
    assert foot['scrolls'] and foot['atTop'] and foot['midway'] and foot['atEnd'] and foot['offlineAbove'], 'the main button must be in view wherever the sheet is scrolled, with the offline link above it at the end'
    turn(a, '6', '.0'); a.click('#goBtn'); a.wait_for_selector('#resultsView:not([hidden]) .card', timeout=40000); a.wait_for_timeout(500)
    tappable(['#backBtn'], 44, 'results')
    readable(['.card.on .card-go'], 'chosen route'); tappable(['.card.on .card-go'], 44, 'chosen route')
    open_route(a)
    assert reach()==['routeAsk'] and a.get_attribute('#routeAsk','role')=='dialog', 'a pop-up is announced as one, and what is under it is out of reach'
    readable(['#startRunBtn'], 'route pop-up'); a.click('#demoRunBtn'); a.wait_for_timeout(2500)
    # The run screen: the buttons a runner presses on the move.
    tappable(['#muteBtn','#pauseBtn','#endBtn'], 50, 'run screen'); tappable(['#homeBtn'], 44, 'run screen'); readable(['#navNote','.nav-stats span','.nav-hero span','#homeBtn'], 'run screen')
    a.click('#pauseBtn'); a.wait_for_timeout(150); tappable(['#homeBtn','#reportRunBtn'], 44, 'run screen, paused'); readable(['#reportRunBtn'], 'run screen, paused'); a.click('#pauseBtn'); a.wait_for_timeout(150)
    a.evaluate('window.__stubMap._drag()'); a.wait_for_timeout(100)
    over=a.evaluate("(() => { const r = document.getElementById('recenterBtn').getBoundingClientRect(), p = document.querySelector('.nav-bottom').getBoundingClientRect(); return { gap: Math.round(p.top - r.bottom), right: Math.round(innerWidth - r.right) }; })()")
    print('ACCESS re-center:', over); assert 0 <= over['gap'] <= 20 and over['right']==12, 'Re-center sits just above the bottom panel, at the right, and never on it'
    # The banner stays inside the screen whatever it says: "Route complete" carries a line that never wraps, and it
    # used to push the banner and the caption under it 70 points past the right edge of a phone.
    long_line=a.evaluate("(() => { const s = document.getElementById('navStreet'), c = document.getElementById('navCaption'), keep = [s.textContent, c.textContent]; s.textContent = 'Keep going if you like. End run when you\\u2019re done.'; c.textContent = 'Run finished. 8.1 kilometers in 42 minutes. Average pace 5 minutes 14 seconds per kilometer.'; const right = (e) => Math.round(innerWidth - e.getBoundingClientRect().right); const out = { banner: right(document.querySelector('.nav-banner')), caption: right(c) }; s.textContent = keep[0]; c.textContent = keep[1]; return out; })()")
    print('ACCESS banner with a long line, room at the right:', long_line); assert long_line['banner']==12 and long_line['caption']>=12, 'the run banner and its caption stay inside the screen'
    a.click('#recenterBtn'); a.click('#endBtn'); a.click('#endBtn'); a.wait_for_timeout(400)
    assert a.evaluate("[...document.getElementById('navView').children].filter(e => !e.inert && !e.hidden).map(e => e.id)")==['navFinish'], 'with the finish card up, the run screen under it is out of reach'
    a.click('#finishDone'); a.wait_for_timeout(300)
    # Settings: nothing behind the page answers the Tab key; the ring is plain to see; two choices fill their row.
    a.evaluate("window.__rtt.navigate('settings')"); a.wait_for_timeout(400)
    a.focus('#settingsBack'); stops=[]
    for _ in range(80):
        a.keyboard.press('Tab'); st=a.evaluate("(() => { const e = document.activeElement; return e === document.body ? null : { id: e.id, inside: !!e.closest('#settings'), ring: getComputedStyle(e).outlineStyle + ' ' + getComputedStyle(e).outlineWidth }; })()")
        if st and st['id']=='settingsBack': break
        if st: stops.append(st)
    print('ACCESS Tab in Settings: stops', len(stops), '| outside the page', len([x for x in stops if not x['inside']]), '| rings', sorted(set(x['ring'] for x in stops)))
    assert len(stops)>=15 and all(x['inside'] for x in stops), 'with Settings open, the Tab key stays in Settings'
    assert all(x['ring']=='solid 3px' for x in stops), 'every control shows the keyboard ring'
    fill=a.evaluate("['setUnits','setTheme','setLang'].map((id) => { const g = document.getElementById(id), w = [...g.children].reduce((t, b) => t + b.getBoundingClientRect().width, 0); return Math.round(w / g.clientWidth * 100); })")
    print('ACCESS two choices fill their row (% of it):', fill); assert all(x>=95 for x in fill), fill
    readable(['.set-row small','.set-hint','.set-sub'], 'settings'); tappable(['#settingsBack','.voice-row .play','#setUnits button','#setWarn button'], 44, 'settings')
    assert a.evaluate("document.getElementById('setSplits').closest('label').querySelector('small').textContent")=='Every kilometer or mile: the distance and your pace', 'Settings says what a split says: distance and pace, never what is left'
    off=a.evaluate("getComputedStyle(document.getElementById('setQuiet')).backgroundColor"); assert off=='rgb(124, 130, 139)', off  # the edge colour: 3.9 to 1 on white (it was 2.6)
    # The title bar stays on top of what scrolls under it: a switch used to show through it.
    bar=a.evaluate("(() => { const p = document.getElementById('settings'), sw = document.getElementById('setQuiet'), b = p.querySelector('.page-bar').getBoundingClientRect(); p.scrollTop += sw.getBoundingClientRect().top - (b.top + 14); const r = sw.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); const res = { switchUnderBar: r.top >= b.top && r.bottom <= b.bottom + 2, barOnTop: !!hit && !!hit.closest('.page-bar') }; p.scrollTop = 0; return res; })()")
    print('ACCESS Settings title bar over a scrolled switch:', bar); assert bar['switchUnderBar'] and bar['barOnTop'], 'a switch scrolled under the title bar of a page must be hidden by it'
    # "Reduce Motion" on the phone: the menu and the sheet appear in place.
    a.emulate_media(reduced_motion='reduce'); calm=a.evaluate("[getComputedStyle(document.getElementById('rail')).transitionDuration, getComputedStyle(document.getElementById('sheet')).transitionDuration]"); a.emulate_media(reduced_motion='no-preference')
    print('ACCESS reduce motion:', calm); assert calm==['0s','0s'], calm
    # Hebrew: writing starts at the right inside a card, a number with its unit follows the page, and the list's heading is Hebrew.
    a.click('#setLang [data-v="he"]'); a.wait_for_timeout(300); a.click('#settingsBack'); a.wait_for_timeout(300)
    pill=a.evaluate("(() => { const r = document.getElementById('mapBack').getBoundingClientRect(), b = document.querySelector('.brand').getBoundingClientRect(); return { shown: r.width > 0, fromRight: Math.round(innerWidth - r.right), brandFromRight: Math.round(innerWidth - b.right) }; })()")
    print('ACCESS Hebrew start-point pill:', pill); assert (not pill['shown']) or (pill['fromRight']==16 and pill['brandFromRight']<=20), 'in Hebrew the Start point pill sits on the right, under the brand pill'
    he=a.evaluate("(() => { const c = document.querySelector('.card'), d = c.querySelector('.card-dist'), n = d.firstChild, u = d.querySelector('small'); const rg = document.createRange(); rg.selectNode(n); const nr = rg.getBoundingClientRect(), ur = u.getBoundingClientRect(), cr = c.getBoundingClientRect(), f = c.querySelector('ul li'); const fr = document.createRange(); fr.selectNodeContents(f); const lr = fr.getBoundingClientRect(); return { align: getComputedStyle(c).textAlign, numberRightOfUnit: nr.left >= ur.right - 1, numberAtRight: Math.round(cr.right - nr.right), lineAtRight: Math.round(cr.right - lr.right), heading: (document.querySelector('#places .places-title') || {}).textContent, style: getComputedStyle(document.querySelector('#runStyle button.on small')).textAlign }; })()")  # the words under the row of run styles (its three names are centred, like any three-way choice)
    print('ACCESS Hebrew card:', he)
    assert he['align'] in ('start','right') and he['style'] in ('start','right') and he['numberRightOfUnit'] and he['numberAtRight']<=20 and he['lineAtRight']<=20, 'in Hebrew a card reads from its right edge, with the number before its unit'
    assert he['heading']=='מקומות ריצה בסביבה', 'the heading of the running spots is Hebrew in Hebrew'
    ca.close()
    # ---- CLARIFY: with no start point the main button names what is missing; a pin tapped on the map is named plainly ----
    cn=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2); cn.add_init_script(INIT)
    n=cn.new_page(); n.route('**/*', route); n.goto('http://127.0.0.1:8766/index.html'); n.wait_for_timeout(600)
    if n.is_visible('#profileSkip'): n.click('#profileSkip'); n.wait_for_timeout(200)
    n.click('.mode-card[data-nav="run"]'); n.wait_for_timeout(800)
    print('CLARIFY no start: button:', n.text_content('#goBtn'), '| disabled:', n.is_disabled('#goBtn'), '| line:', n.text_content('#startLine'))
    assert n.evaluate('window.__rtt.state.start')==None and n.text_content('#goBtn')=='Set a start point first' and n.is_disabled('#goBtn'), 'with no start the main button must say what is missing'
    n.evaluate("document.querySelector('.rail-item[data-nav=\"tour\"]').click()"); n.wait_for_timeout(200)
    assert n.text_content('#goBtn')=='Set a start point first', 'the tour says the same while it has no start'
    n.evaluate("document.querySelector('.rail-item[data-nav=\"run\"]').click()"); n.wait_for_timeout(200)
    n.wait_for_function('window.__rtt.map._ready === true', timeout=15000); n.wait_for_timeout(400)
    # The tap is handed to the map itself (a mouse click on the test browser's map canvas is not always taken as one).
    n.evaluate("(() => { const g = window.__rtt.map._gl, c = g.getCenter(); g.fire('click', { lngLat: c, point: g.project(c) }); })()"); n.wait_for_timeout(600)
    print('CLARIFY pin tapped: line:', n.text_content('#startLine'), '| button:', n.text_content('#goBtn'), '| disabled:', n.is_disabled('#goBtn'))
    assert n.text_content('#startLine')=='Starting from your pin on the map' and n.text_content('#goBtn')=='Find my routes' and not n.is_disabled('#goBtn'), 'a tapped pin is named plainly and the button offers the search'
    # DISTILL: the map shows the pin in the middle of the part that can be seen, above the sheet (not under its edge).
    pin=n.evaluate("(() => { const e = window.__rtt.map._gl._lastEase || {}; return { offset: e.offset || null, want: (130 - (document.getElementById('sheet').offsetHeight + 24)) / 2 }; })()")
    print('DISTILL pin shown above the sheet: asked', pin['offset'], '| half the covered height:', pin['want'])
    assert pin['offset'] and pin['offset'][0]==0 and abs(pin['offset'][1]-pin['want'])<=2 and pin['offset'][1] < -80, 'the tapped pin must be shown in the middle of the visible map, above the sheet'
    assert n.eval_on_selector('#setQuiet','e=>e.closest("label").querySelector("small").textContent')=='Only turns and the off-route chime', 'Quiet mode names the chime, not a warning'
    # ---- ROUND TWO (Nov 27): planning said at the button; the count of three running out; My runs; the menu; text boxes ----
    n.evaluate(f"window.__rtt.setStart({lat0},{lon0},'your pin on the map')"); n.wait_for_timeout(300)
    st=n.evaluate("(() => { document.getElementById('goBtn').click(); const g = document.getElementById('goBtn'); return { label: g.textContent, line: document.getElementById('goStatus').textContent, box: document.getElementById('status').hidden, working: g.classList.contains('working'), disabled: g.disabled, opacity: getComputedStyle(g).opacity, bg: getComputedStyle(g).backgroundColor }; })()")
    print('PLANNING at the button:', st)
    assert st=={'label':'Finding your routes…','line':'Getting ready…','box':True,'working':True,'disabled':True,'opacity':'1','bg':'rgb(255, 85, 0)'}, 'while routes are sought the button says so in full colour, a line above it says what is done, and no box covers the map'
    n.wait_for_selector('#resultsView:not([hidden]) .card', timeout=40000); n.wait_for_timeout(300)
    assert n.text_content('#goStatus')=='' and n.text_content('#goBtn')=='Find my routes' and not n.evaluate("document.getElementById('goBtn').classList.contains('working')"), 'with the routes found the button is itself again'
    cn.grant_permissions(['geolocation']); cn.set_geolocation({'latitude':lat0,'longitude':lon0,'accuracy':5})
    open_route(n); n.click('#startRunBtn'); n.wait_for_timeout(400)
    assert n.is_visible('#countdown') and n.text_content('#countNum')=='3' and n.text_content('#countdown span')=='Tap to start now', 'the count is up'
    n.wait_for_timeout(3000)
    assert n.is_hidden('#countdown') and n.evaluate("document.body.classList.contains('navigating')"), 'left alone, the count of three ends and the run starts by itself'
    foot=n.evaluate("(() => { const h = document.getElementById('homeBtn'), f = h.parentElement; return { share: getComputedStyle(document.getElementById('shareLiveBtn')).display, home: Math.round(h.getBoundingClientRect().width), row: Math.round(f.getBoundingClientRect().width) }; })()")
    print('SHARE a guest on a run:', foot)
    assert foot['share']=='none' and foot['home']==foot['row'], 'a guest is not shown a Share button that cannot work mid-run; the way home fills the row'
    print('COUNT ran out and the run started:', n.evaluate("document.body.classList.contains('navigating')"))
    n.evaluate("window.__rtt.state.start.town = { name: 'Haifa', local: 'חיפה' }")
    n.click('#endBtn'); n.click('#endBtn'); n.wait_for_timeout(400)
    named=n.evaluate("({ name: document.getElementById('finishName').textContent, route: window.__rtt.nav.active.route.name, town: document.getElementById('finishTown').textContent, shown: !document.getElementById('finishTown').hidden, size: parseFloat(getComputedStyle(document.getElementById('finishTown')).fontSize) })")
    print('FINISH card, with a town:', named)
    assert named['name']==named['route'] and named['town']=='Haifa' and named['shown'] and named['size']==13, 'the finish card says the town of the start under the route\'s name'
    n.click('#finishDelete'); n.wait_for_timeout(300)
    assert n.is_visible('#navFinish') and n.text_content('#finishDelete')=='Tap again to delete', 'one tap on Delete run deletes nothing'
    n.click('#finishDelete'); n.wait_for_timeout(400)
    assert n.is_hidden('#navView') and n.text_content('#toast')=='Run discarded.' and n.evaluate("(async () => (await window.__rtt.journal.list()).length)()")==0, 'the second tap drops the run: the run screen closes and nothing is kept'
    print('DELETE second tap: run screen closed:', n.is_hidden('#navView'), '| toast:', n.text_content('#toast'))
    # My runs with nothing in it leads to the planner; with runs it leads with the distance and the towns run.
    n.evaluate("window.__rtt.navigate('runs')"); n.wait_for_timeout(500)
    empty=n.evaluate("({ shown: !document.getElementById('runsEmpty').hidden, words: document.querySelector('#runsEmpty b').textContent, art: Math.round(document.querySelector('.runs-empty-art').getBoundingClientRect().width), summary: document.getElementById('runsSummary').textContent, towns: document.getElementById('runsTowns').hidden })")
    print('MY RUNS empty:', empty)
    assert empty=={'shown':True,'words':'No runs yet','art':92,'summary':'','towns':True}, 'an empty journal says so, with its icon'
    n.click('#runsPlan'); n.wait_for_timeout(400)
    assert n.is_hidden('#runs') and n.evaluate("document.body.dataset.view")=='app', '"Plan a run" opens the planner'
    n.evaluate("(async () => { const mk = (time, city, cityLocal, distance) => ({ id: time + '-t', time, endedAt: time, distance, elapsed: distance * 330, pace: 330, finished: true, name: 'Loop', type: 'loop', planned: distance, place: null, start: { lat: 32.08, lon: 34.78, label: 'Hotel' }, dest: null, units: 'km', country: false, rerouted: false, latlngs: [], track: [], onPlan: null, picture: null, city, cityLocal }); for (const r of [mk('2026-11-20T06:00:00Z', 'Lisbon', 'Lisboa', 5000), mk('2026-11-22T06:00:00Z', 'Tel Aviv-Yafo', 'תל אביב-יפו', 8000), mk('2026-11-24T06:00:00Z', 'Tel Aviv-Yafo', 'תל אביב-יפו', 6000), mk('2026-11-25T06:00:00Z', null, null, 3000)]) { if (r.city === 'Lisbon') { r.name = 'Along the Tagus River to Fado Museum and back'; r.nameLocal = 'Along the Rio Tejo to Museu do Fado and back'; } await window.__rtt.journal.save(r); } })()")
    n.evaluate("window.__rtt.navigate('runs')"); n.wait_for_timeout(600)
    full=n.evaluate("({ big: document.querySelector('#runsSummary b').textContent, rest: document.querySelector('#runsSummary span').textContent, label: document.querySelector('#runsTowns span').textContent, towns: [...document.querySelectorAll('#runsTowns b')].map(b => b.textContent), face: getComputedStyle(document.querySelector('#runsSummary b')).fontFamily.split(',')[0], empty: document.getElementById('runsEmpty').hidden, cards: document.querySelectorAll('.run-card').length })")
    print('MY RUNS with runs:', full)
    assert full['big']=='22.0 km' and full['rest'].startswith('in 4 runs · ') and full['label']=='2 towns run' and full['towns']==['Tel Aviv-Yafo2','Lisbon'] and 'Barlow Condensed' in full['face'] and full['empty'] and full['cards']==4, 'My runs leads with the distance in all, then the towns run, most runs first; a run with no town is not counted among them'
    n.evaluate("window.__rtt.setLanguage('he'); window.__rtt.applyLanguage(); window.__rtt.navigate('runs')"); n.wait_for_timeout(600)
    he=n.evaluate("({ label: document.querySelector('#runsTowns span').textContent, towns: [...document.querySelectorAll('#runsTowns b')].map(b => b.textContent), rest: document.querySelector('#runsSummary span').textContent })")
    print('MY RUNS in Hebrew:', he)
    # A run on a route named for a place: in Hebrew its name carries the place as written locally, and English gets its own name back.
    he_names=n.eval_on_selector_all('.run-card b','e=>e.map(x=>x.textContent)')
    assert 'לאורך Rio Tejo עד Museu do Fado וחזרה' in he_names and not any('Tagus' in x or 'and back' in x for x in he_names), ('a saved run named for a place must read in Hebrew with the local name', he_names)
    n.evaluate("window.__rtt.setLanguage('en'); window.__rtt.applyLanguage()"); n.wait_for_timeout(300)
    en_names=n.eval_on_selector_all('.run-card b','e=>e.map(x=>x.textContent)')
    assert 'Along the Tagus River to Fado Museum and back' in en_names and not any(re.search('[\u0590-\u05FF]', x) for x in en_names), ('back in English the run has its English name', en_names)
    print('MY RUNS a run named for a place:', [x for x in he_names if 'Rio' in x], '|', [x for x in en_names if 'Tagus' in x])
    assert he['towns']==['תל אביב-יפו2','Lisboa'] and he['label']=='2 ערים שרצת בהן' and he['rest'].startswith('ב-4 ריצות · '), 'in Hebrew the towns are written as they are written locally'
    n.evaluate("window.__rtt.setLanguage('en'); window.__rtt.applyLanguage(); window.__rtt.navigate('run')"); n.wait_for_timeout(400)
    small=n.evaluate("({ stripe: getComputedStyle(document.querySelector('.rail-item.on')).boxShadow, tint: getComputedStyle(document.querySelector('.rail-item.on')).backgroundColor !== getComputedStyle(document.querySelector('.rail-item:not(.on)')).backgroundColor, finish: getComputedStyle(document.getElementById('destInput')).fontSize, note: getComputedStyle(document.getElementById('reportNote')).fontSize })")
    print('SMALL things:', small)
    assert small=={'stripe':'none','tint':True,'finish':'16px','note':'16px'}, 'the menu marks the current item with a tint and no stripe; text boxes are 16px so the iPhone does not zoom in'
    # ---- "Where locals run" for a guest: the switch cannot be turned, and says why ----
    n.evaluate("window.__rtt.navigate('settings')"); n.wait_for_timeout(300)
    loc=n.evaluate("(() => { const i = document.getElementById('setLocals'); return [i.disabled, i.checked, i.closest('.set-row').querySelector('small').textContent]; })()")
    print('LOCALS in Settings, a guest:', loc)
    assert loc==[True, False, 'Log in to turn this on.'], loc
    n.evaluate("document.getElementById('settings').hidden = true")
    # ---- "No route here": said once, at the button, in the planner's words; its link clear of the button under it ----
    cf=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2); cf.add_init_script(INIT)
    f=cf.new_page(); f.route('**/*', route); f.goto('http://127.0.0.1:8766/index.html'); f.wait_for_timeout(600)
    if f.is_visible('#profileSkip'): f.click('#profileSkip'); f.wait_for_timeout(200)
    f.click('.mode-card[data-nav="run"]'); f.wait_for_timeout(800)
    f.evaluate("(() => { window.__rtt.engine.plan = async () => { throw new Error('No runnable streets were found around this start.'); }; })()")
    f.evaluate(f"window.__rtt.setStart({lat0}, {lon0}, 'Test start')"); f.wait_for_timeout(600)
    f.click('#goBtn'); f.wait_for_selector('#planFail:not([hidden])', timeout=8000); f.wait_for_timeout(300)
    fail=f.evaluate("(() => { const l = document.getElementById('planFailSend'), strip = getComputedStyle(l, '::after'), t = document.getElementById('toast'); return { line: document.getElementById('planFailText').textContent, twice: !t.hidden && t.textContent.includes('No runnable'), role: document.getElementById('planFail').getAttribute('role'), clear: document.getElementById('goBtn').getBoundingClientRect().top - l.getBoundingClientRect().bottom + parseFloat(strip.bottom) }; })()")
    print('NO ROUTE:', fail)
    assert fail['line']=='No runnable streets were found around this start.' and not fail['twice'] and fail['role']=='status' and fail['clear'] >= 0, ('the failure is said once, and the link\'s finger strip ends above the button', fail)
    cf.close()
    # ---- Two quick taps stay two taps: no double-tap zoom anywhere on the page (End run and Delete are tapped twice) ----
    touch=n.evaluate("['html', '#endBtn', '#finishDelete', '#goBtn'].map((s) => getComputedStyle(document.querySelector(s)).touchAction)")
    print('TAPS touch-action of the page, End run, Delete run, Find my routes:', touch)
    assert touch[0]=='manipulation' and all(t in ('manipulation', 'auto') for t in touch[1:]), ('the page must not zoom on a double tap', touch)
    # ---- ANDROID (Dec 12, 2026): what the Android app adds, as far as a browser can show it ----
    # Back (Android's button or edge swipe) closes one thing a press, in a fixed order, and never ends a run.
    ca=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2); ca.add_init_script(INIT)
    # The bright theme and no night map, whatever the hour this runs at: the status bar check below is about a bright screen.
    ca.add_init_script("localStorage.setItem('rtt-settings', JSON.stringify({ theme: 'light', darkMap: false, language: 'en' }));")
    d=ca.new_page(); d.route('**/*', route); d.goto('http://127.0.0.1:8766/index.html'); d.wait_for_timeout(600)
    if d.is_visible('#profileSkip'): d.click('#profileSkip'); d.wait_for_timeout(200)
    bars=[d.evaluate('window.__rtt.barIconsDark()')]
    d.click('.mode-card[data-nav="run"]'); d.wait_for_timeout(800)
    d.evaluate(f"window.__rtt.setStart({lat0}, {lon0}, 'Test start')"); d.wait_for_timeout(600)
    bars.append(d.evaluate('window.__rtt.barIconsDark()'))
    night=d.evaluate("(() => { document.body.classList.add('map-dark'); const dark = window.__rtt.barIconsDark(); document.body.classList.remove('map-dark'); return dark; })()")
    assert night is False, 'over the night map the status bar keeps white icons'
    d.click('#goBtn'); d.wait_for_selector('.card', timeout=90000); d.wait_for_timeout(600)
    open_route(d)
    d.evaluate("document.getElementById('appMenu').click()"); d.wait_for_timeout(300)
    where=lambda: d.evaluate("({ sheet: !document.getElementById('routeAsk').hidden, menu: document.querySelector('.rail').classList.contains('open'), routes: window.__rtt.state.routes.length, view: document.body.dataset.view })")
    assert where()=={'sheet':True,'menu':True,'routes':where()['routes'],'view':'app'} and where()['routes']>=1, where()
    steps=[]
    for _ in range(5): steps.append((d.evaluate('window.__rtt.goBack()'), where())); d.wait_for_timeout(250)
    print('ANDROID Back, press by press:', [x[0] for x in steps])
    assert [x[0] for x in steps]==['route','menu','routes','planner','aside'], steps
    assert not steps[0][1]['sheet'] and steps[0][1]['menu'] and not steps[1][1]['menu'] and steps[1][1]['routes']>=1 and steps[2][1]['routes']==0 and steps[2][1]['view']=='app' and steps[3][1]['view']=='home', ('each press closes one thing: the sheet, the menu, the routes, the planner', steps)
    # A page leaves by its own back arrow.
    d.evaluate("window.__rtt.navigate('settings')"); d.wait_for_timeout(300)
    bars.append(d.evaluate('window.__rtt.barIconsDark()'))
    assert d.evaluate('window.__rtt.goBack()')=='page:settings' and d.is_hidden('#settings'), 'Back closes a page as its own arrow does'
    # During a run Back closes a sheet and nothing more.
    d.click('.mode-card[data-nav="run"]'); d.wait_for_timeout(600)
    d.evaluate(f"window.__rtt.setStart({lat0}, {lon0}, 'Test start')"); d.wait_for_timeout(600)
    d.click('#goBtn'); d.wait_for_selector('.card', timeout=90000); d.wait_for_timeout(600)
    open_route(d); d.click('#demoRunBtn'); d.wait_for_timeout(1500)
    d.click('#pauseBtn'); d.wait_for_timeout(300); d.click('#reportRunBtn'); d.wait_for_timeout(300)
    run_back=[d.evaluate('window.__rtt.goBack()'), d.is_hidden('#reportAsk'), d.evaluate('window.__rtt.goBack()'), d.evaluate('window.__rtt.goBack()'), d.evaluate("!!window.__rtt.nav.active && document.body.classList.contains('navigating')")]
    print('ANDROID Back during a run:', run_back)
    assert run_back==['report', True, 'run', 'run', True], 'during a run Back closes the open sheet and then does nothing: the run is never ended or left by it'
    # Apple's rows show in the iPhone app alone; the status bar's icons are dark over a bright screen only.
    rows=d.evaluate("(() => { const seen = () => [...document.querySelectorAll('#settings .set-row.ios-only')].filter((r) => getComputedStyle(r).display !== 'none').length; const c = document.body.classList; const web = seen(); c.add('native', 'native-android'); const android = seen(); c.remove('native-android'); c.add('native-ios'); const ios = seen(); c.remove('native', 'native-ios'); return { web, android, ios }; })()")
    print('ANDROID Apple-only rows shown:', rows, '| status bar icons dark (cover, bright planner, a page):', bars)
    assert rows=={'web':0,'android':0,'ios':3}, 'Apple Health, the Lock Screen card and the Apple Watch are offered in the iPhone app only'
    # Health Connect's switch: in the Android app, and only on a phone that has Health Connect (Android 14 and later).
    hc=d.evaluate("(() => { const shown = () => getComputedStyle(document.getElementById('setHealthConnect').closest('.set-row')).display !== 'none'; const c = document.body.classList; const web = shown(); c.add('native', 'native-android'); const old = shown(); c.add('health-connect'); const android = shown(); c.remove('native-android', 'health-connect'); c.add('native-ios'); const ios = shown(); c.remove('native', 'native-ios'); return { web, old, android, ios, title: document.getElementById('setHealthConnect').closest('.set-row').querySelector('b').textContent }; })()")
    print('ANDROID Health Connect switch shown:', hc)
    assert hc=={'web':False,'old':False,'android':True,'ios':False,'title':'Save runs to Health Connect'}, 'the Health Connect switch shows in the Android app where the phone has Health Connect, and nowhere else'
    # Its heading, "After the run", comes and goes with it; the row follows the iPhone's rows, so the iPhone's Settings read as before.
    hh=d.evaluate("(() => { const h = document.querySelector('#settings h2.health-connect-only'); const shown = () => getComputedStyle(h).display !== 'none'; const c = document.body.classList; const web = shown(); c.add('native', 'native-android', 'health-connect'); const android = shown(); c.remove('native-android', 'health-connect'); c.add('native-ios'); const ios = shown(); c.remove('native', 'native-ios'); const rows = [...document.querySelectorAll('#settings .set-row b')].map((b) => b.textContent); return { web, android, ios, text: h.textContent, next: h.nextElementSibling.querySelector('b').textContent, afterWatch: rows.indexOf('Save runs to Health Connect') > rows.indexOf('Apple Watch'), line: document.getElementById('setHealthConnectLine').textContent }; })()")
    print('ANDROID Health Connect heading:', hh)
    assert hh=={'web':False,'android':True,'ios':False,'text':'After the run','next':'Save runs to Health Connect','afterWatch':True,'line':'Every run you keep becomes an exercise in Health Connect: distance, time and the route'}, 'the Health Connect row has its own heading on Android, and sits after the iPhone-only rows'
    # The band behind the phone's clock and icons: on Android, over the map only (the class comes from the app; here the style is checked).
    band=d.evaluate("(() => { const c = document.body.classList; const look = () => { const s = getComputedStyle(document.body, '::before'); return s.content !== 'none' && s.position === 'fixed' && s.pointerEvents === 'none' ? s.zIndex : ''; }; const web = look(); c.add('native', 'native-android'); const off = look(); c.add('bar-on-map'); const on = look(); c.remove('native', 'native-android', 'bar-on-map'); c.add('native', 'native-ios', 'bar-on-map'); const ios = look(); c.remove('native', 'native-ios', 'bar-on-map'); return { web, off, on, ios }; })()")
    # The paragraph about the Android app on the Terms page: on the website and in the Android app, not in the iPhone app.
    para=d.evaluate("(() => { const p = document.getElementById('termsHealthConnect'); const shown = () => getComputedStyle(p).display !== 'none'; const c = document.body.classList; const web = shown(); c.add('native', 'native-android'); const android = shown(); c.remove('native-android'); c.add('native-ios'); const ios = shown(); c.remove('native', 'native-ios'); return { web, android, ios, starts: p.textContent.slice(0, 19) }; })()")
    print('ANDROID Health Connect paragraph on the Terms page:', para)
    assert para=={'web':True,'android':True,'ios':False,'starts':'In the Android app '}, 'the Health Connect paragraph of the Terms page shows on the website and in the Android app, not in the iPhone app'
    print('ANDROID band behind the status bar:', band)
    assert band=={'web':'','off':'','on':'1059','ios':''}, 'the band behind the status bar is drawn in the Android app over the map, under the run\'s own layer (1060), so a sheet\'s veil and the finish card dim it'
    assert bars==[False, True, True], 'white icons over the cover photograph, dark ones over the bright map and a bright page'
    ca.close()
    # ---- POLISH: the links of the privacy and support pages can be read (4.5 to 1 at least) ----
    for doc in ('privacy.html','support.html'):
        n.goto('http://127.0.0.1:8766/'+doc); n.wait_for_timeout(200)
        link=n.evaluate(CONTRAST, ['a']); print('POLISH link contrast,', doc+':', link)
        assert link[0][1] is not None and link[0][1] >= 4.5, f'{doc}: a link is too faint to read: {link[0][1]} to 1'
    cn.close()
    # ---- DISTILL: a phone without the house voices lists three voices it can use, the chosen one among them ----
    cv=b.new_context(viewport={'width':390,'height':844}, device_scale_factor=2)
    cv.add_init_script(INIT + "\n(() => { const all = speechSynthesis.getVoices(); speechSynthesis.getVoices = () => all.filter((v) => !/Zoe|Tom/.test(v.name)); })();")
    v=cv.new_page(); v.route('**/*', route); v.goto('http://127.0.0.1:8766/index.html'); v.wait_for_timeout(900)
    v.evaluate("window.__rtt.navigate('settings')"); v.wait_for_timeout(400)
    VR="e=>e.map(r=>({name:r.querySelector('b').textContent, on:r.classList.contains('on'), missing:r.classList.contains('missing'), play:!!r.querySelector('.play')}))"
    rows=v.eval_on_selector_all('.voice-row', VR); print('DISTILL voices, no house voice:', [r['name']+('*' if r['on'] else '') for r in rows], '| more:', v.text_content('#voiceMore'), '| hint shown:', v.is_visible('#voiceHint'))
    assert len(rows)==3 and all(r['play'] and not r['missing'] for r in rows) and sum(r['on'] for r in rows)==1 and v.is_visible('#voiceMore') and v.is_visible('#voiceHint'), 'three voices that can be used, one of them chosen; no greyed voice on top; the rest behind "More voices"'
    v.click('#voiceMore'); v.wait_for_timeout(150); more=v.eval_on_selector_all('.voice-row', VR)
    assert len(more)>4 and [r['name'] for r in more if r['missing']]==[r['name'] for r in more[-2:]]==['Zoe','Tom'] and v.text_content('#voiceMore')=='Fewer voices', 'all the voices, the two this phone lacks last'
    pick=more[4]['name']; v.click(f'.voice-row:has(b:text-is("{pick}")) .who'); v.wait_for_timeout(150); v.click('#voiceMore'); v.wait_for_timeout(150)
    few=v.eval_on_selector_all('.voice-row', VR); print('DISTILL voices after choosing', pick+':', [r['name']+('*' if r['on'] else '') for r in few])
    assert len(few)==4 and few[0]['name']==pick and few[0]['on'], 'a voice chosen from the rest stays in the short list, first'
    cv.close()
    b.close()
srv.shutdown()
print('\n'.join(logs) or 'no console errors')
