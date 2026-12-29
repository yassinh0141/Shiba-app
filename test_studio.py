import os,sys,tempfile,threading,json
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,'app')
from test_shiba_app import Client,server
from studio import backend
os.environ['SHIBA_QUIET_LOGS']='1'
with tempfile.TemporaryDirectory() as tmp:
 http=server.make_server('127.0.0.1',0,Path(tmp))
 threading.Thread(target=http.serve_forever,daemon=True).start()
 base='http://127.0.0.1:'+str(http.server_port)
 anon=Client(base)
 def register(name):
  c=Client(base)
  code,r,_=c.request('POST','/api/auth/register',dict(username=name+'@example.com',handle=name,display_name=name,password='sample-test-246710'))
  assert code==201,(code,r)
  return c,r['user']['id']
 owner,uid=register('testowner')
 friend,eid=register('editora')
 stranger,_=register('outsider')
 os.environ['SHIBA_OWNER_ID']=uid
 pid=''
 def api(c=owner,path='',data=None,status=200,headers=None):
  code,r,head=c.request('POST' if data is not None else 'GET','/api/studio'+path+'?p='+pid,data,{'X-Studio':'1',**(headers or {})})
  assert code==status,(path,code,str(r)[:130])
  return r
 api(anon,status=401)
 for path in ['/studio','/studio/atlas.css','/studio/atlas.js','/studio/sky.webp']:
  assert owner.request('GET',path)[0]==200
  assert anon.request('GET',path)[0]==(200 if path=='/studio' else 401)
 pid=api()['id'];api(friend,status=403)
 api(owner,'/rename',{'name':'Test project'});assert api()['name']=='Test project'
 assert owner.request('GET','/api/studio?v=2&p='+pid)[1]['unchanged']
 assert owner.request('POST','/api/studio/save?p='+pid,{})[0]==403
 assert api(owner,'/lookup',{'handle':'EditorA'})['uid']==eid
 api(owner,'/member',{'handle':'editora','uid':eid});api(friend,'/lookup',dict(handle='outsider'),403)
 data={'name':'Test animal','kind':'Animal','Diet':'Grass'}
 entry=api(friend,'/save',dict(data=data))['id']
 api(owner,'/save',dict(data=data,id=entry,rev=1))
 api(friend,'/save',dict(data=data,id=entry,rev=1),409)
 raw=Path('studio/sky.webp').read_bytes()
 small=Path('app/public/shiba.jpeg').read_bytes()
 api(friend,'/upload',small+raw,headers={'X-Entry':entry,'X-Preview':str(len(small))})
 photo=api()['items'][0]['images'][0]['id']
 assert api(friend,'/file/'+photo)==raw
 api(stranger,'/file/'+photo,status=403)
 api(owner,'/message',dict(text='Hello',entry=entry))
 prefix=json.dumps(dict(text='voice',entry=entry)).encode()
 audio=next(Path('app/public/audio').glob('*.mp3')).read_bytes()
 api(friend,'/voice',prefix+audio,headers={'X-Prefix':str(len(prefix)),'Content-Type':'audio/mpeg'})
 voice=api()['messages'][-1]['audio']
 assert api(owner,'/file/'+voice)==audio
 assert api(owner,'/file/'+voice,status=206,headers={'Range':'bytes=1-6'})==audio[1:7]
 api(stranger,'/file/'+voice,status=403)
 api(owner,'/task',dict(text='Check diet',who='editora',entry=entry))
 task=api(friend)['tasks'][0]
 api(friend,'/task',dict(task,done=True))
 api(owner,'/task',task,409)
 q=dict(provider='OpenAI',text='',prompt='check',entry=entry)
 api(friend,'/ask',q,400)
 with patch.dict(os.environ,STUDIO_AI_PROJECT=pid,STUDIO_OPENAI_KEY='mock',STUDIO_OPENAI_MODEL='test',STUDIO_AI_DAILY='1'),patch.object(backend,'ask',return_value='Mock response') as call:
  api(friend,'/ask',q);assert 'Grass' in call.call_args.args[1]
  api(owner,'/ask',q,400)
  assert api()['answers'][0]['text']=='Mock response'
  assert call.call_count==1
 api(friend,'/remove',dict(id=entry,rev=3),403)
 other=api(friend,'/create',dict(name='Separate'))['id']
 primary=pid;pid=other
 api(owner,status=403);assert not api(friend)['items'];api(friend,'/file/'+voice,status=404)
 pid=primary
 api(owner,'/member',dict(handle='editora',uid=eid,remove=True))
 api(friend,status=403);api(friend,'/file/'+voice,status=403)
 api(owner,'/remove',dict(id=entry,rev=3));api(owner,'/file/'+photo,status=404)
 http.shutdown()
 print('PASS: private projects, two editors, task conflicts, text, audio playback, image privacy, membership revocation, mock AI cap')
