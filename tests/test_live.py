import unittest, requests,json
from pathlib import Path
url='https://qzewsffiztsdpgqajwyy.supabase.co/functions/v1/class-score/'
sample=Path('docs/sample.jpg').read_bytes()
def api(a,t='',bad=False,data=None,**p):
    headers={'x-session':t}
    if data is not None: headers['x-stamp']=p.get('stamp','')
    r=requests.post(url+a,headers=headers,data=data,json=p if data is None else None,timeout=35)
    if bad:
        assert 400<=r.status_code<500,(a,r.status_code)
        return
    assert r.ok,(a,r.status_code,r.reason)
    return r.content if a in ('image','test') else r.json()

class Live(unittest.TestCase):
 def test_public_cannot_claim(self):
    api('student',bad=True,first=True,invite='invalid',id='00000000001',name='模拟甲')
    api('list',bad=True)

 @unittest.skipUnless(__import__('os').getenv('SCORE_SANDBOX')=='yes','requires isolated synthetic record')
 def test_first_receipt(self):
    import re
    admin=Path('local/正式凭证/管理员.txt').read_text(encoding='utf-8-sig')
    z=api('login',id=re.search(r'学号 (\d+)',admin)[1],name=re.search(r'姓名 (\S+)',admin)[1],code=re.search(r'管理凭证 (\w+)',admin)[1])['token']
    invite=api('list',z)['invite']
    api('logout',z)
    user=dict(id='00000000099',name='模拟验证')
    api('student',bad=True,first=True,**user)
    a=api('student',first=True,invite=invite,**user)['token']
    b=api('student',first=True,invite=invite,**user)['token']
    self.assertFalse(api('mine',a)['row']['files'])
    key=api('upload',a,data=sample,stamp='')['key']
    api('send',b,True,files=[key],stamp='')
    code=api('send',a,files=[key],stamp='')['editCode']
    self.assertEqual(len(code),32)
    api('mine',b,True)
    api('image',b,True,key=key)
    api('student',bad=True,first=True,invite=invite,**user)
    api('student',bad=True,code='wrong',**user)
    api('logout',a)
    x=api('student',code=code,**user)['token']
    self.assertEqual(api('image',x,key=key),sample)
    stamp=api('mine',x)['row']['stamp']
    key2=api('upload',x,data=sample,stamp=stamp)['key']
    self.assertNotIn('editCode',api('send',x,stamp=stamp,files=[key2]))
    api('logout',x)
    y=api('student',code=code,**user)['token']
    self.assertEqual(api('image',y,key=key2),sample)
    api('logout',y)

 def test_probe(self):
    if not api('info')['demo']:self.skipTest('demo only')
    self.assertEqual(api('test',data=sample),sample)
    api('test',bad=True,data=b'wrong')
 def test_flow(self):
    if not Path('local/demo.json').exists() or not api('info')['demo']:self.skipTest('demo only')
    a,b,c,d=json.loads(Path('local/demo.json').read_text())
    user=dict(id='00000000001',name='模拟甲')
    api('login',bad=True,**user,code=a)
    api('student',bad=True,**user,code=b)
    x=api('student',**user,code=a)['token']
    y=api('student',id='00000000002',name='模拟乙',code=b)['token']
    z=api('login',id='00000000011',name='模拟班长',code=d)['token']
    api('list',x,True)
    api('list',bad=True)
    api('deadline',z,deadline='')
    stamp=api('mine',x)['row']['stamp'] or ''
    api('upload',x,True,data=b'not jpeg',stamp=stamp)
    key=api('upload',x,data=sample,stamp=stamp)['key']
    api('send',y,True,files=[key],stamp='')
    api('send',x,True,files=[key]*13,stamp=stamp)
    api('send',x,files=[key],stamp=stamp)
    api('send',x,True,files=[key],stamp=stamp)
    api('image',y,True,key=key)
    self.assertEqual(api('image',z,key=key),sample)
    self.assertEqual(api('image',x,key=key),sample)
    row=api('list',z)['rows'][0]
    api('return',z,id=user['id'],stamp=row['stamp'],note='测试退回')
    row=api('mine',x)['row']
    self.assertTrue(row['returned'])
    api('deadline',z,deadline='now')
    try:api('upload',x,True,data=sample,stamp=row['stamp'])
    finally:api('deadline',z,deadline='')
    key2=api('upload',x,data=sample,stamp=row['stamp'])['key']
    api('send',x,files=[key2],stamp=row['stamp'])
    api('image',x,True,key=key)
    api('score',z,id=user['id'],stamp=api('mine',x)['row']['stamp'],note='模拟评分',score='1.25')
    self.assertEqual(api('mine',x)['row']['score'],1.25)
    for t in (x,y,z):api('logout',t)
    api('list',z,True)


