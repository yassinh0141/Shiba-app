from studio.backend import ask
from unittest.mock import patch
from io import BytesIO
import os,json
for provider,resp in [
    ('OpenAI',{'output':[{'type':'message','content':[{'type':'output_text','text':'draft'}]}]}),
    ('Claude',{'content':[{'type':'text','text':'draft'}]}),
    ('Gemini',{'candidates':[{'content':{'parts':[{'text':'draft'}]}}]})]:
    base='STUDIO_'+provider.upper()
    with patch.dict(os.environ,{base+'_KEY':'mocksecret',base+'_MODEL':'model'}),patch('studio.backend.urlopen',return_value=BytesIO(json.dumps(resp).encode())) as mock:
        assert ask(provider,'example')=='draft'
        req=mock.call_args.args[0]
        assert 'mocksecret' not in req.full_url and b'mocksecret' not in req.data and b'example' in req.data
print('PASS: three AI request and response formats against fixtures, no network calls')
