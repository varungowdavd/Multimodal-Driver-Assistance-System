from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from threading import Thread
from pathlib import Path
import json, subprocess, time, uuid, urllib.request, re, os, tempfile, hashlib, io
from PIL import Image
from playwright.sync_api import sync_playwright, expect

root=Path(__file__).resolve().parents[1]
preview_dir=tempfile.mkdtemp(prefix='drivesense-preview-')
seen=[]
feature_frames=set()
paired_frames=[]
feature_pose=[1,2,3]
session=str(uuid.uuid4())
class Stub(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def send_json(self,obj):
        raw=json.dumps(obj).encode()
        self.send_response(200); self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
    def do_GET(self):
        if self.server.server_port==8001:
            self.send_json({'status':'healthy','classes':{'0':'awake','1':'drowsy'}})
        elif self.server.server_port==8003:self.send_json({'status':'healthy','service':'DriveSense facial features'})
        elif self.path=='/commands':
            self.send_json({'commands':[{'intent':'lights_on','examples':{'en':'Turn on headlights','kn':'ಲೈಟ್ ಆನ್ ಮಾಡಿ','hi':'लाइट चालू करो'}},
                {'intent':'air_conditioning_on','examples':{'en':'Turn on AC','kn':'ಎಸಿ ಆನ್ ಮಾಡಿ','hi':'एसी चालू करो'}}], 'languages':{'en':'English','kn':'ಕನ್ನಡ','hi':'हिन्दी'}})
        else:self.send_json({'status':'healthy','intent_model':'ready'})
    def do_DELETE(self):
        seen.append(('delete',self.path));self.send_json({'deleted':True})
    def do_POST(self):
        data=self.rfile.read(int(self.headers.get('Content-Length','0')))
        seen.append(('post',self.path,len(data)))
        if self.path=='/observe':
            with Image.open(io.BytesIO(data)) as image:w,h=image.size
            feature_frames.add(hashlib.sha256(data).hexdigest())
            self.send_json({'ok':True,'face_count':1,'image_shape':{'width':w,'height':h},'features':{'ear':.12,'mar':.55,'face_box':[100,40,400,min(h,300)],'pose':feature_pose}})
        elif self.path=='/monitor/sessions':
            assert json.loads(data)['drowsy_class_ids']==[1]
            self.send_json({'session_id':session})
        elif '/frame?sequence=' in self.path:
            assert b'frame.jpg' in data
            seq=int(self.path.split('=')[-1])
            jpg=data[data.index(b'\xff\xd8'):data.rindex(b'\xff\xd9')+2]
            digest=hashlib.sha256(jpg).hexdigest()
            if digest in feature_frames:paired_frames.append(digest)
            with Image.open(io.BytesIO(jpg)) as image:w,h=image.size
            self.send_json({'ok':True,'state':'drowsy','observation_stale':False,'observation_age_seconds':0.1,'consecutive_drowsy':min(3,seq),'inference_time_ms':94.3,'detections':[{'class_name':'drowsy','confidence':.88,'bbox':{'x1':130,'y1':60,'x2':340,'y2':260}}],'image_shape':{'width':w,'height':h},'event':{'event_id':str(uuid.uuid4())} if seq==3 else None})
        elif self.path=='/audio':
            assert b'RIFF' in data and b'WAVE' in data and len(data)>100000
            assert re.search(rb'name="language"\r\n\r\nen\r\n',data)
            self.send_json({'text':'Turn off headlights','intent':'lights_off','accepted':True,'score':None,'processing_ms':907.78,
                            'response':'Demo: turn off headlights.','response_language':'en','command_language':'en','transcript_language':'en',
                            'language_source':'selected','language_probability':None,'canonical_command':'Turn off headlights','recognition_method':'exact_command','executed':False})
        elif self.path=='/transcribe':
            assert b'RIFF' in data and b'WAVE' in data
            self.send_json({'text':'Hey DriveSense, Turn on headlights','language':'en'})
        else:
            request=json.loads(data)
            if request['text']=='Turn on headlights':
                assert request['language']=='en'
                self.send_json({'text':request['text'],'intent':'lights_on','accepted':True,'score':None,'processing_ms':2,
                                'response':'Demo: turn on headlights.','response_language':'en','command_language':'en',
                                'canonical_command':'Turn on headlights','recognition_method':'exact_command','executed':False})
            else:
                assert request=={'text':'Turn on AC','language':'en'}
                self.send_json({'text':'Turn on AC','intent':'air_conditioning_on','accepted':True,'score':.8454,'processing_ms':907.78,
                                'response':'Demo: turn air conditioning on.','response_language':'en','command_language':'en',
                                'canonical_command':'Turn on AC','executed':False})

servers=[]
p=None
try:
    for port in (8001,8002,8003):
        s=ThreadingHTTPServer(('127.0.0.1',port),Stub);servers.append(s);Thread(target=s.serve_forever,daemon=True).start()
    p=subprocess.Popen(['node','dashboard-server.js'],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    for i in range(40):
        try:
            urllib.request.urlopen('http://127.0.0.1:5173/health',timeout=1).read();break
        except Exception:time.sleep(.15)
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(executable_path=os.environ.get('DRIVESENSE_CHROMIUM') or None,headless=True,args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
        page=browser.new_page(viewport={'width':1440,'height':1080},device_scale_factor=1,permissions=['camera','microphone'],accept_downloads=True)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('console',lambda e:print('console:',e.text) if e.type=='error' else None)
        page.goto('http://127.0.0.1:5173/')
        expect(page.locator("#onlineCount")).to_have_text("4")
        page.screenshot(path=str(Path(preview_dir)/'desktop.png'),full_page=True)
        def view(name):
            page.locator(f'nav a[data-view="{name}"]').click()
            expect(page.locator('body')).to_have_attribute('data-view',name)
        view('proximity')
        page.get_by_role('button',name='Top view',exact=True).click()
        expect(page.get_by_role('button',name='3D view',exact=True)).to_be_visible()
        page.get_by_role('button',name='3D view',exact=True).click()
        page.get_by_role('button',name='Connect simulation').click()
        expect(page.locator("#radarCaption")).to_contain_text("4 synthetic",timeout=15000)
        page.get_by_role('button',name='Test event').click()
        expect(page.locator("#receiptCount")).to_have_text("2")
        assert page.locator('#driverD').inner_text()=='Outside radius'
        view('overview')
        assert page.locator('#voiceLanguage').count()==0
        assert page.locator('[data-twin-command]').count()==0
        page.locator('#commandInput').fill('Turn on headlights')
        page.locator('#sendCommand').click()
        expect(page.locator('#voiceTranscript')).to_have_text('Turn on headlights')
        expect(page.locator('#twinHeadlights')).to_have_text('On')
        expect(page.locator('#voiceScore')).to_have_text('Exact')
        page.locator('#commandInput').fill('Turn on AC')
        page.locator('#sendCommand').click()
        expect(page.locator("#voiceStatus")).to_have_text("Command recognized",timeout=10000)
        assert page.locator('#voiceScore').inner_text()=='85%'
        view('proximity')
        page.get_by_role('button',name='Disconnect',exact=True).click()
        expect(page.locator('#radarCaption')).to_have_text('Simulation disconnected')
        page.get_by_role('button',name='Connect simulation').click()
        expect(page.locator('#radarCaption')).to_contain_text('4 synthetic',timeout=15000)
        page.locator('#relay').check()
        page.get_by_role('button',name='Start monitoring').click()
        expect(page.locator('body')).to_have_attribute('data-view','monitor')
        expect(page.locator("#streakValue")).to_have_text("3 / 3",timeout=25000)
        assert page.locator('#monitorState').inner_text()=='Drowsy observed'
        expect(page.locator('#earValue')).to_have_text('0.120',timeout=20000)
        expect(page.locator('#fusionState')).to_have_text(re.compile('Aligned closure|Mixed evidence'),timeout=20000)
        assert paired_frames, 'No exact JPEG shared between feature and YOLO APIs'
        expect(page.locator('#warningDeck')).to_have_attribute('data-warning','active')
        expect(page.locator('#warningCount')).to_have_text('2',timeout=12000)
        page.get_by_role('button',name='Mute',exact=True).click()
        count=page.locator('#warningCount').inner_text()
        page.wait_for_timeout(3500)
        assert page.locator('#warningCount').inner_text()==count
        expect(page.locator('#warningDeck')).to_have_attribute('data-warning','active')
        page.get_by_role('button',name='Unmute',exact=True).click()
        expect(page.locator('#receiptCount')).to_have_text('4',timeout=10000)
        expect(page.locator('#analyticsState')).to_have_text('Live')
        expect(page.locator('#analyticsWarnings')).to_have_text('1')
        expect(page.locator('#analyticsDrowsy')).to_have_text('100.0%')
        assert page.locator('#analyticsSave').is_disabled()
        page.locator('#calibrateOrientation').click()
        expect(page.locator('#orientationState')).to_have_text('Within reference',timeout=18000)
        feature_pose[:]=[1,42,3]
        expect(page.locator('#orientationState')).to_have_text('Sustained deviation',timeout=12000)
        expect(page.locator('#orientationEpisodes')).to_have_text('1')
        expect(page.locator('#analyticsOrientation')).to_contain_text('1 sustained episodes')
        feature_pose[:]=[1,2,3]
        expect(page.locator('#orientationState')).to_have_text('Within reference')
        # Existing warning remains enabled; opt in only for the additional
        # same-frame closure agreement experiment.
        page.locator('#adaptiveWarning').check()
        expect(page.locator('#evidenceCadence')).to_have_text('Adaptive · 2 s',timeout=15000)
        expect(page.locator('#warningDeck')).to_have_attribute('data-warning','active')
        page.locator('#adaptiveWarning').uncheck()
        expect(page.locator('#evidenceCadence')).to_have_text('Standard · 3 s')
        page.locator('#evidenceFusion').screenshot(path=str(Path(preview_dir)/'fusion.png'))
        page.locator('#orientationPanel').screenshot(path=str(Path(preview_dir)/'orientation.png'))
        page.screenshot(path=str(Path(preview_dir)/'active.png'),full_page=True)
        page.get_by_role('button',name='■ Stop',exact=True).click()
        expect(page.locator("#startCamera")).to_be_enabled(timeout=15000)
        assert page.locator('#camera').evaluate('(v)=>v.srcObject===null')
        expect(page.locator('#warningDeck')).to_have_attribute('data-warning','inactive')
        expect(page.locator('#fusionState')).to_have_text('Unknown')
        expect(page.locator('#earValue')).to_have_text('—')
        expect(page.locator('#analyticsState')).to_have_text('Completed')
        expect(page.locator('#analyticsSave')).to_be_enabled()
        view('analytics')
        page.locator('#analyticsMetric').select_option('fusion')
        expect(page.locator('#analyticsFusion')).to_contain_text('closure agreement')
        page.locator('#analyticsMetric').select_option('orientation')
        page.locator('#analyticsTable summary').click()
        assert page.locator('#analyticsRows tr').count()>=1
        page.locator('#analyticsTable summary').click()
        page.locator('#analyticsSave').click()
        expect(page.locator('#analyticsNotice')).to_contain_text('Session saved')
        assert page.locator('#analyticsSession option').count()==2
        for control,suffix in [('#analyticsSummary','-summary.csv'),('#analyticsTimeline','-timeline.csv')]:
            with page.expect_download() as artifact:
                page.locator(control).click()
            assert artifact.value.suggested_filename.endswith(suffix)
            assert 'adaptiveChimes' in Path(artifact.value.path()).read_text(encoding='utf-8')
        page.locator('#analytics').screenshot(path=str(Path(preview_dir)/'analytics.png'))
        view('voice')
        page.get_by_role('button',name='● Record',exact=True).click()
        expect(page.locator('#voiceTranscript')).to_have_text('Turn off headlights',timeout=25000)
        expect(page.locator('#voiceLanguageResult')).to_have_text('English · Selected')
        expect(page.locator('#twinHeadlights')).to_have_text('Off')
        expect(page.locator("#voiceStatus")).to_have_text("Command recognized",timeout=25000)
        assert any(x[1]=='/audio' for x in seen)
        view('proximity')
        page.get_by_role('button',name='Disconnect',exact=True).click()
        expect(page.locator("#radarCaption")).to_have_text("Simulation disconnected")
        view('activity')
        with page.expect_download() as info:
            page.get_by_role('button',name='Export CSV').click()
        assert info.value.suggested_filename=='drivesense-session-events.csv'
        assert not errors,errors
        page.set_viewport_size({'width':390,'height':844})
        page.reload()
        expect(page.locator("#onlineCount")).to_have_text("4")
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        view('analytics')
        expect(page.locator('#analyticsSession option')).to_have_count(2)
        page.locator('#analyticsSession').select_option(index=1)
        expect(page.locator('#analyticsState')).to_have_text('Completed')
        expect(page.locator('#analyticsDrowsy')).to_have_text('100.0%')
        page.locator('#analytics').screenshot(path=str(Path(preview_dir)/'analytics-mobile.png'))
        page.once('dialog',lambda d:d.accept())
        page.locator('#analyticsDelete').click()
        expect(page.locator('#analyticsSession option')).to_have_count(1)
        assert not errors,errors
        view('overview')
        page.screenshot(path=str(Path(preview_dir)/'mobile.png'),full_page=True)
        browser.close()
        print('PASS: desktop/mobile layout, service health, 4 actual Socket.IO clients, typed commands, fake webcam with temporal result, camera stop and fake microphone WAV proxy.',flush=True)
        print('Preview screenshots:',preview_dir)
        print('Browser page errors:',errors)
        print('Upstream mock requests:',seen)
finally:
    if p:
        p.terminate()
        try:p.wait(timeout=5)
        except subprocess.TimeoutExpired:p.kill()
        print(p.stdout.read())
    for s in servers:s.shutdown();s.server_close()
