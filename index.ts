import jpeg from "npm:jpeg-js@0.4.4"
const base=Deno.env.get('SUPABASE_URL')!,secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const headers={'Access-Control-Allow-Origin':'https://zhitai0529.github.io','Access-Control-Allow-Headers':'content-type,x-session,x-stamp','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
const json=(v:unknown,status=200)=>Response.json(v,{headers,status})
const image=(v:Uint8Array)=>new Response(v,{headers:{...headers,'Content-Type':'image/jpeg'}})
async function digest(v:string|Uint8Array){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof v==='string'?new TextEncoder().encode(v):v)),n=>n.toString(16).padStart(2,'0')).join('')}
async function api(path:string,body?:unknown,method='POST'){
 const raw=body instanceof Uint8Array
 const r=await fetch(base+path,{method,headers:{apikey:secret,Authorization:'Bearer '+secret,'Content-Type':raw?'image/jpeg':'application/json','Cache-Control':'no-store'},body:raw?body:JSON.stringify(body)})
 if(!r.ok){console.error(path.split('/').slice(0,4).join('/'),r.status);throw Error()}
 return method==='GET'?new Uint8Array(await r.arrayBuffer()):r.json()
}
const rpc=(name:string,obj:unknown)=>api('/rest/v1/rpc/'+name,obj)
const bucket='/storage/v1/object/score-proof'
async function clean(){
 const keys=await rpc('score_gc',{done:[]})
 if(keys?.length){await api(bucket,{prefixes:keys},'DELETE');await rpc('score_gc',{done:keys})}
}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers})
 if(req.method!=='POST')return json({},405)
 try{
 const action=new URL(req.url).pathname.split('/').pop()!
 const ip=await digest(req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')?.split(',').pop()||'unknown')
 const hash=await digest(req.headers.get('x-session')||'')
 const call=(fields={})=>rpc('score_api',{p:{...fields,action,ip,hash}})
 const size=Number(req.headers.get('content-length'))
 if(!size||size>(action==='upload'?1048576:action==='test'?18082:32768))return json({error:'文件过大或为空'},413)
 if(action==='test'){
 const data=new Uint8Array(await req.arrayBuffer())
 if(await digest(data)!=='f6ae9c536554d4586678e741aa4fb7d24a7b6b837b451aa9b0ec39af1088ee76'||!(await call()).ok)return json({error:'测试未启用或过于频繁'},403)
 const path='/storage/v1/object/score-probe',key=crypto.randomUUID()+'.jpg'
 await api(path+'/'+key,data)
 try{return image(await api(path+'/'+key,undefined,'GET'))}finally{await api(path,{prefixes:[key]},'DELETE')}
 }
 if(action==='upload'){
 const key=crypto.randomUUID()+'.jpg'
 const result=await rpc('score_api',{p:{ip,hash,action:'stage',stamp:req.headers.get('x-stamp')||'',key}})
 if(!result.ok)return json(result,403)
 const data=new Uint8Array(await req.arrayBuffer())
 try{
 if(data[0]!==255||data[1]!==216||data.at(-2)!==255||data.at(-1)!==217)throw Error()
 jpeg.decode(data,{useTArray:true,maxResolutionInMP:5,maxMemoryUsageInMB:80,tolerantDecoding:false})
 }catch{return json({error:'图片格式无效，请重新截图'},400)}
 await api(bucket+'/'+key,data)
 return json({key})
 }
 if(!['student','login','info','logout','mine','image','list','deadline','renew','score','return','send'].includes(action))return json({},403)
 const {id,name,code,remember,invite,first,key,stamp,files,materials,deadline,score,note}=await req.json()
 const token=crypto.randomUUID().replaceAll('-','')
 if(action==='score'&&!/^\d{1,5}(\.\d{1,2})?$/.test(String(score)))return json({error:'请输入有效分数'},400)
 const result=await call({id,name,remember:remember===true,invite,first:first===true,issue:action==='send',key,stamp,files,materials,deadline,score,note:String(note??''),secret:await digest(String(code||'')),newhash:await digest(token)})
 if(result.error)return json(result,403)
 if(action==='send'&&result.issued)result.editCode=token
 if(action==='image'&&result.ok)return image(await api(bucket+'/'+key,undefined,'GET'))
 if(['student','login','renew'].includes(action))result.token=token
 if(['student','send','login'].includes(action))EdgeRuntime.waitUntil(clean().catch(()=>console.error('gc failed')))
 return json(result)
 }catch{return json({error:'请求失败，请刷新检查记录'},400)}
})
