import {createServer} from 'node:http'
import {existsSync,readFileSync,writeFileSync,renameSync,statSync,createReadStream} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {spawn} from 'node:child_process'
const dir=fileURLToPath(new URL('.',import.meta.url))
const files=['Review Vibe Killer.html','Rehearse Vibe Killer.html','Vibe Killer - Narrated pitch.mp4','Vibe Killer - Presenter cut.mp4']
function validate(data){
 if(!data||!Number.isSafeInteger(data.revision)||data.revision<0||typeof data.ready!=='boolean'||!Array.isArray(data.notes)||data.notes.length>2000||(!data.notes.length&&data.ready))throw Error('Invalid batch')
 const ids=new Set()
 const notes=data.notes.map(({id,time,text,cut})=>{
  if(typeof id!=='string'||!/^[a-z0-9-]{1,70}$/i.test(id)||ids.has(id)||!Number.isFinite(time)||time<0||time>300||typeof text!=='string'||!text.trim()||text.length>6000||!['Narrated','Presenter'].includes(cut))throw Error('Invalid prompt')
  ids.add(id)
  return {id,time,cut,text:text.trim()}
 }).sort((a,b)=>a.time-b.time)
 return {revision:data.revision,ready:data.ready,notes}
}
export async function start(port=5346,file=join(dir,'Edit prompts.json')){
 const read=()=>existsSync(file)?validate(JSON.parse(readFileSync(file,'utf8'))):{revision:0,ready:false,notes:[]}
 const server=createServer(async(req,res)=>{
  const close=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  try{
   const host='127.0.0.1:'+server.address().port
   if(req.headers.host!==host)return close(403,'Invalid host')
   const path=decodeURIComponent(req.url.split('?')[0])
   if(path==='/history'){
    if(req.method!=='GET')return close(405,'Read only')
    const archive=join(dir,'.review-history','Original timeline - nine edits.json')
    return close(200,existsSync(archive)?validate(JSON.parse(readFileSync(archive,'utf8'))):{notes:[]})
   }
   if(path==='/batch'){
    if(req.method==='GET')return close(200,read())
    if(req.method!=='PUT'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return close(403,'Local requests only')
    const chunks=[];let size=0
    for await(const chunk of req){size+=chunk.length;if(size>4000000)return close(413,'Batch too large');chunks.push(chunk)}
    let draft
    try{draft=validate(JSON.parse(Buffer.concat(chunks).toString()))}catch{return close(400,'Invalid prompt data')}
    const prior=read()
    if(prior.revision!==draft.revision)return close(409,'This batch changed in another tab. Reload before saving.')
    if(prior.ready&&(draft.ready||JSON.stringify(prior.notes)!==JSON.stringify(draft.notes)))return close(409,'Reopen the batch before making changes.')
    const next={...draft,revision:prior.revision+1,updatedAt:new Date().toISOString(),project:'Vibe Killer',durationSeconds:300}
    writeFileSync(file+'.tmp',JSON.stringify(next,null,2)+'\n',{mode:0o600});renameSync(file+'.tmp',file)
    return close(200,next)
   }
   const name=path==='/'?files[0]:path.slice(1)
   if(!['GET','HEAD'].includes(req.method)||!files.includes(name))return close(404,'Not found')
   const src=join(dir,name),n=statSync(src).size
   res.setHeader('Content-Type',name.endsWith('.html')?'text/html; charset=utf-8':'video/mp4')
   res.setHeader('Accept-Ranges','bytes')
   let from=0,to=n-1
   if(req.headers.range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if(m){from=m[1]?Number(m[1]):Math.max(0,n-Number(m[2]));to=m[1]&&m[2]?Math.min(n-1,Number(m[2])):n-1}
    if(!m||from>to||from>=n){res.writeHead(416,{'Content-Range':'bytes */'+n});return res.end()}
    res.statusCode=206;res.setHeader('Content-Range','bytes '+from+'-'+to+'/'+n)
   }
   res.setHeader('Content-Length',to-from+1)
   if(req.method==='HEAD')return res.end()
   const stream=createReadStream(src,{start:from,end:to});res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res)
  }catch{if(!res.headersSent)close(500,'Could not access the review files.');else res.destroy()}
 })
 await new Promise((yes,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',yes)})
 return server
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const url='http://127.0.0.1:5346/'
 try{await start();console.log('Vibe Killer review is running at '+url+'\nKeep this window open while reviewing. Press Control+C to stop.')}
 catch(e){if(e.code!=='EADDRINUSE'||!(await fetch(url+'batch').then(r=>r.json()).then(d=>Array.isArray(d.notes)).catch(()=>false)))throw e}
 if(process.argv.includes('--open'))spawn('/usr/bin/open',[url],{stdio:'ignore'})
}
