"""Shiba Projects. Mount only with Shiba's session checks."""
import json, os, re, secrets, shutil, sqlite3, time
from contextlib import closing
from pathlib import Path
from urllib.parse import urlsplit,parse_qs,unquote
from urllib.request import Request, urlopen

HERE=Path(__file__).resolve().parent
MB=1024*1024
KINDS='Planet Animal Plant Food Place People Technology Artifact Vehicle Architecture Culture Map Document Research Other'.split()
FILES={'/studio':('index.html','text/html; charset=utf-8'),'/studio/atlas.js':('atlas.js','text/javascript'),'/studio/atlas.css':('atlas.css','text/css'),'/studio/sky.webp':('sky.webp','image/webp')}
MIGRATION="""
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT,owner TEXT,v INTEGER,body TEXT);
CREATE TABLE IF NOT EXISTS members(project TEXT,uid TEXT,PRIMARY KEY(project,uid));
CREATE INDEX IF NOT EXISTS by_member ON members(uid);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, project TEXT, type TEXT, bytes BLOB);
CREATE INDEX IF NOT EXISTS by_project ON files(project);
CREATE TABLE IF NOT EXISTS runs(project TEXT, day TEXT, by_user TEXT, provider TEXT);
"""
def key():return secrets.token_hex(16)
def need(ok,msg='Invalid request'):
    if not ok:raise ValueError(msg)
def enabled(pid):
    if pid!=os.getenv('STUDIO_AI_PROJECT','') or not pid or not os.getenv('STUDIO_AI_DAILY','0').isdigit() or int(os.getenv('STUDIO_AI_DAILY','0'))<1:return []
    return [s for s in ['OpenAI','Claude','Gemini'] if os.getenv('STUDIO_'+s.upper()+'_KEY') and os.getenv('STUDIO_'+s.upper()+'_MODEL')]
def ask(provider,brief):
    prefix='STUDIO_'+provider.upper()
    model=os.environ[prefix+'_MODEL']
    token=os.environ[prefix+'_KEY']
    need(re.fullmatch(r'[a-zA-Z0-9._-]+',model),'Invalid model setting')
    headers={'Content-Type':'application/json'}
    if provider=='OpenAI':
        endpoint='https://api.openai.com/v1/responses'
        headers['Authorization']='Bearer '+token
        payload={'model':model,'input':brief,'max_output_tokens':1200,'store':False}
    elif provider=='Claude':
        endpoint='https://api.anthropic.com/v1/messages'
        headers.update({'x-api-key':token,'anthropic-version':'2023-06-01'})
        payload={'model':model,'messages':[{'role':'user','content':brief}],'max_tokens':1200}
    else:
        endpoint='https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent'
        headers['x-goog-api-key']=token
        payload={'contents':[{'parts':[{'text':brief}]}],'generationConfig':{'maxOutputTokens':1200}}
    try:
        with urlopen(Request(endpoint,json.dumps(payload).encode(),headers),timeout=45) as response:
            out=json.load(response)
        if provider=='OpenAI':
            text='\n'.join(c['text'] for item in out['output'] if item['type']=='message' for c in item['content'] if c['type']=='output_text')
        elif provider=='Claude':
            text='\n'.join(c['text'] for c in out['content'] if c['type']=='text')
        else:
            text='\n'.join(c.get('text','') for c in out['candidates'][0]['content']['parts'] if not c.get('thought'))
    except Exception:
        raise ValueError('Provider unavailable. Check model, key and API allowance.') from None
    need(text.strip(),'No text returned.')
    return text[:12000]
def serve(h,data,mime):
    size=len(data)
    rg=re.fullmatch(r'bytes=(\d+)-(\d*)',h.headers.get('Range','')) if mime.startswith('audio/') else None
    if rg:
        a=int(rg[1]);b=min(int(rg[2] or size-1),size-1)
        if not 0<=a<=b<size:return h.send_error(416)
        h.send_response(206);h.send_header('Content-Range',f'bytes {a}-{b}/{size}')
        data=data[a:b+1]
    else:h.send_response(200)
    if mime.startswith('audio/'):h.send_header('Accept-Ranges','bytes')
    for k,v in [('Content-Length',str(len(data))),('Content-Type',mime),('Cache-Control','no-store, private'),('X-Content-Type-Options','nosniff'),('Cross-Origin-Resource-Policy','same-origin'),('Referrer-Policy','no-referrer'),('Content-Security-Policy',"default-src 'self'; media-src 'self' blob:; img-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")]:
        h.send_header(k,v)
    h.end_headers();h.wfile.write(data)

def handle(h):
    def fail(n,s):return h._send_json(n,{'error':s})
    try:
        with closing(h.app.connect()) as users:
            if urlsplit(h.path).path=='/studio' and not h._current_user(users):
                h.send_response(303)
                h.send_header('Location','/?projects=1')
                h.send_header('Cache-Control','no-store')
                h.end_headers()
                return
            user=h._require_active_user(users)
            if not user:return
            if user['id'] in ('usr_shiba_demo','usr_shiba_news'):return fail(403,'Use a personal account.')
            parsed=urlsplit(h.path)
            if parsed.path in FILES:
                fn,kind=FILES[parsed.path]
                return serve(h,(HERE/fn).read_bytes(),kind)
            post=h.command=='POST'
            if post and (h.headers.get('X-Studio')!='1' or h.headers.get('Sec-Fetch-Site','same-origin')!='same-origin'):return fail(403,'Open Shiba first.')
            with closing(sqlite3.connect(h.app.data_dir/'studio.sqlite',timeout=12)) as db,db:
                db.row_factory=sqlite3.Row
                db.executescript(MIGRATION)
                return route(h,users,db,user,parsed,post,fail)
    except (TypeError,ValueError,KeyError,AttributeError) as e:
        return fail(400,str(e)[:160] if type(e)==ValueError else 'Invalid request.')
    except sqlite3.Error:return fail(503,'Workspace storage unavailable.')

def route(h,users,db,u,parsed,post,fail):
    uid=u['id'];me=u['handle'] or u['display_name']
    pid=parse_qs(parsed.query).get('p',[''])[0]
    path=parsed.path.removeprefix('/api/studio')
    now=int(time.time())
    def reply(obj):
        db.commit()
        return h._send_json(200,obj)
    def create(name):
        need(isinstance(name,str) and 0<len(name.strip())<=85,'Enter a shorter project name.')
        need(db.execute('select count(*) from projects where owner=?',(uid,)).fetchone()[0]<20,'Project limit reached.')
        project=key()
        body={k:[] for k in ['items','messages','events','tasks','answers']}
        db.execute('insert into projects values (?,?,?,1,?)',(project,name.strip(),uid,json.dumps(body)))
        db.execute('insert into members values (?,?)',(project,uid))
        return project
    def projects():
        return [dict(r) for r in db.execute('select p.id,p.name from projects p join members m on m.project=p.id where m.uid=? order by p.rowid',(uid,))]
    def load():
        return db.execute('select p.* from projects p join members m on m.project=p.id where p.id=? and m.uid=?',(pid,uid)).fetchone()
    def members():
        ids=[r[0] for r in db.execute('select uid from members where project=?',(pid,))]
        return {v:row[0] for v in ids if (row:=users.execute('select handle from user_handles where user_id=?',(v,)).fetchone())}
    def amount():
        return db.execute('select coalesce(sum(length(bytes)),0) from files where project=?',(pid,)).fetchone()[0]
    meta={};raw=preview=None
    if post and path in ('/upload','/voice'):
        n=int(h.headers.get('Content-Length',0))
        need(0<n<=16*MB,'File too large.')
        if not load():return fail(403,'Project unavailable.')
        data=h.rfile.read(n);need(len(data)==n)
        if path=='/voice':
            split=int(h.headers['X-Prefix']);need(0<split<=24000 and 0<n-split<=8*MB)
            meta=json.loads(data[:split]);need(isinstance(meta,dict))
            raw=data[split:];mime=h.headers.get_content_type()
            need((mime in ('audio/mp4','audio/x-m4a','audio/m4a') and raw[4:8]==b'ftyp') or
                 (mime in ('audio/webm','audio/ogg','audio/wav','audio/x-wav','audio/mpeg','audio/aac') and raw.startswith((b'\x1aE\xdf\xa3',b'OggS',b'RIFF',b'ID3',b'\xff'))),'Use an M4A, WebM, OGG, WAV or MP3 note.')
        else:
            split=int(h.headers['X-Preview']);need(0<split<=300000 and 0<n-split<=15*MB)
            preview=data[:split];raw=data[split:];need(preview.startswith(b'\xff\xd8\xff'))
            mime=next((m for sig,m in [(b'\xff\xd8\xff','jpeg'),(b'\x89PNG\r\n\x1a\n','png'),(b'GIF89a','gif'),(b'GIF87a','gif')] if raw.startswith(sig)),None)
            if raw[:4]==b'RIFF' and raw[8:12]==b'WEBP':mime='webp'
            need(mime,'Use JPEG, PNG, GIF or WebP.');mime='image/'+mime
    elif post:meta=h._read_json()
    if post or not pid:db.execute('begin immediate')
    if post and path=='/create':return reply({'id':create(meta['name'])})
    if not pid and not post and not path:
        choices=projects()
        pid=choices[0]['id'] if choices else create('My project')
    row=load()
    if not row:return fail(403,'Project unavailable.')
    owner=row['owner']==uid
    if not post and path.startswith('/file/'):
        f=db.execute('select type,bytes from files where project=? and id=?',(pid,path[6:])).fetchone()
        if not f:return fail(404,'Missing file.')
        return serve(h,f['bytes'],f['type'])
    if not post and parse_qs(parsed.query).get('v',[''])[0]==str(row['v']):
        return reply({'unchanged':True,'projects':projects()})
    body=json.loads(row['body'])
    if not post:
        need(not path)
        people=members()
        return reply(dict(body,projects=projects(),name=row['name'],id=pid,me=me,lead=people.get(row['owner'],'Owner'),members=list(people.values()),owner=owner,kinds=KINDS,providers=enabled(pid),used=amount(),version=row['v']))
    def event(text,entry=''):
        body['events'].insert(0,dict(time=now,by=me,text=text[:350],entry=entry))
        del body['events'][200:]
    def file(data,typ):
        fid=key()
        db.execute('insert into files values (?,?,?,?)',(fid,pid,typ,data))
        return fid
    if raw:
        need(shutil.disk_usage(h.app.data_dir).free>200*MB+2*n and amount()+n<400*MB,'Media storage limit reached.')
    result={}
    entry=meta.get('entry','')
    records={x['id']:x for x in body['items']}
    if entry:need(entry in records,'Entry unavailable.')
    if path=='/rename':
        if not owner:return fail(403,'Owner only.')
        name=meta['name'].strip()
        need(0<len(name)<=85,'Enter a project name up to 85 characters.')
        db.execute('UPDATE projects SET name=? WHERE id=?',(name,pid))
        event('Renamed project to '+name)
    elif path in ('/lookup','/member'):
        if not owner:return fail(403,'Only the owner can change access.')
        target=users.execute("select u.id,u.display_name from user_handles h join users u on u.id=h.user_id where lower(h.handle)=lower(?) and u.status='active'",(meta['handle'],)).fetchone()
        need(target and target['id'] not in (uid,'usr_shiba_demo','usr_shiba_news'),'Choose another active Shiba member.')
        tid=target['id']
        if path=='/lookup':return reply(dict(name=target['display_name'],uid=tid))
        need(meta['uid']==tid,'Check this account again.')
        if meta.get('remove'):db.execute('delete from members where project=? and uid=?',(pid,tid))
        else:
            need(len(members())<12,'Team is full.')
            db.execute('insert or ignore into members values (?,?)',(pid,tid))
        event(('Removed @' if meta.get('remove') else 'Added @')+meta['handle'])
    elif path in ('/save','/remove','/upload'):
        eid=h.headers.get('X-Entry') if path=='/upload' else meta.get('id')
        rec=records.get(eid)
        if eid or path!='/save':
            need(rec,'Entry unavailable.')
            if path!='/upload' and rec['rev']!=meta.get('rev'):return fail(409,'Edited by a teammate. Copy your changes and reopen the record.')
        if path=='/save':
            d=meta['data']
            need(isinstance(d,dict) and len(d)<=70 and all(isinstance(v,str) and len(v)<=12000 and len(k)<=60 for k,v in d.items()))
            need(d['name'].strip() and d['kind'] in KINDS)
            if rec:body['items'].remove(rec)
            else:rec=dict(id=key(),created=now,rev=0,images=[])
            rec.update(data=d,rev=rec['rev']+1,time=now,by=me)
            body['items'].insert(0,rec);result={'id':rec['id']}
            event(('Added ' if rec['rev']==1 else 'Edited ')+d['name'],rec['id'])
        elif path=='/upload':
            rec['images'].append(dict(id=file(raw,mime),thumb=file(preview,'image/jpeg'),name=unquote(h.headers.get('X-Filename','image'))[:180]))
            rec.update(time=now,by=me,rev=rec['rev']+1)
            event('Added an image to '+rec['data']['name'],eid)
        else:
            if not owner:return fail(403,'Owner only.')
            for im in list(rec['images']):
                if not meta.get('photo') or im['id']==meta['photo']:
                    db.execute('delete from files where project=? and id in (?,?)',(pid,im['id'],im['thumb']))
                    rec['images'].remove(im)
            if not meta.get('photo'):body['items'].remove(rec)
            else:rec['rev']+=1
            event('Removed image or entry · '+rec['data']['name'])
    elif path in ('/voice','/message'):
        text=meta['text']
        need(isinstance(text,str) and len(text)<=5000 and (raw or text.strip()))
        body['messages'].append(dict(id=key(),time=now,by=me,entry=entry,text=text,audio=file(raw,mime) if raw else ''))
        event('Sent a voice note' if raw else 'Posted a message',entry)
    elif path=='/task':
        t=next((t for t in body['tasks'] if t['id']==meta.get('id')),None)
        if meta.get('id') and (not t or t['rev']!=meta.get('rev')):return fail(409,'Task changed. Refresh first.')
        need(meta['who'] in members().values() and isinstance(meta['text'],str) and meta['text'].strip() and len(meta['text'])<=12000)
        if not t:
            t={'id':key(),'rev':0};body['tasks'].insert(0,t)
        t.update(entry=entry,text=meta['text'],who=meta['who'],due=str(meta.get('due',''))[:10],done=bool(meta.get('done')),rev=t['rev']+1)
        event(('Completed ' if t['done'] else 'Updated task · ')+t['text'],entry)
    elif path in ('/reply','/ask'):
        provider=meta['provider'];prompt=meta['prompt'];text=meta['text']
        need(provider in ('OpenAI','Claude','Gemini') and isinstance(prompt,str) and len(prompt)<=3500)
        if path=='/ask':
            need(provider in enabled(pid) and prompt.strip(),'AI disabled.')
            cap=min(100,int(os.getenv('STUDIO_AI_DAILY','0')))
            day=time.strftime('%Y-%m-%d',time.gmtime())
            need(db.execute('select count(*) from runs where project=? and day=?',(pid,day)).fetchone()[0]<cap,'Shared daily request limit reached.')
            db.execute('insert into runs values(?,?,?,?)',(pid,day,uid,provider));db.commit()
            brief=prompt+('\nReference record:\n'+json.dumps(records[entry]['data'],ensure_ascii=False)[:9000] if entry else '')
            text=ask(provider,brief)
            db.execute('begin immediate');row=load()
            if not row:return fail(403,'Access removed.')
            body=json.loads(row['body'])
        need(isinstance(text,str) and 0<len(text)<=12000)
        body['answers'].insert(0,dict(id=key(),provider=provider,by=me,prompt=prompt,text=text,entry=entry,origin='API' if path=='/ask' else 'Pasted reply'))
        event('Shared a '+provider+' draft',entry)
    else:return fail(404,'Unknown operation.')
    encoded=json.dumps(body,ensure_ascii=False)
    need(len(encoded.encode())<=8*MB and shutil.disk_usage(h.app.data_dir).free>160*MB,'Storage reserve reached. Start a new project or free storage.')
    db.execute('update projects set v=v+1,body=? where id=?',(encoded,pid))
    return reply(result)
