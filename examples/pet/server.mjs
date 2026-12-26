import http from 'node:http'
import {randomBytes, createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'

const {CLIENT_ID,CLIENT_SECRET,ISSUER='http://localhost:3000',PET_URL='http://127.0.0.1:3100',PORT=3100}=process.env
if(!CLIENT_ID||!CLIENT_SECRET)throw Error('Configure CLIENT_ID and CLIENT_SECRET')
const page=readFileSync(new URL('./index.html',import.meta.url))
const db=new DatabaseSync(process.env.PET_DB||'pet.sqlite')
db.exec('CREATE TABLE IF NOT EXISTS pets (subject TEXT PRIMARY KEY, fish INTEGER NOT NULL)')
const random=()=>randomBytes(32).toString('base64url')
const sessions=new Map()
setInterval(()=>{for(const [k,v] of sessions)if(v.exp<Date.now())sessions.delete(k)},60000).unref()
const home=new URL(PET_URL).pathname.replace(/\/$/,'')+'/'
const redirect_uri=PET_URL+'/callback'
const go=(res,target)=>{res.writeHead(303,{Location:target});res.end()}
async function request(path,init){
 const res=await fetch(ISSUER+path,{...init,signal:AbortSignal.timeout(6000),redirect:'error'})
 if(!res.ok)throw Error('ReID')
 return res.json()
}
http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Frame-Options','DENY')
 const {pathname,searchParams:q}=new URL(req.url,PET_URL)
 const id=req.headers.cookie?.match(/(?:^|; *)pet=([\w-]+)/)?.[1]
 const session=sessions.get(id)
 function save(data,age){
  sessions.delete(id)
  const key=random()
  if(age)sessions.set(key,{...data,exp:Date.now()+age*1000})
  res.setHeader('Set-Cookie','pet='+key+'; Path='+home+'; HttpOnly; SameSite=Lax; Max-Age='+age+(PET_URL.startsWith('https:')?'; Secure':''))
 }
 try{
  if(req.method==='POST'&&req.headers.origin!==new URL(PET_URL).origin){res.writeHead(403);return res.end()}
  if(pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(page)}
  if(pathname==='/login'){
   const state=random(),verifier=random()
   save({state,verifier},600)
   return go(res,ISSUER+'/oauth/authorize?'+new URLSearchParams({client_id:CLIENT_ID,redirect_uri,response_type:'code',scope:'openid email',state,code_challenge_method:'S256',code_challenge:createHash('sha256').update(verifier).digest('base64url')}))
  }
  if(pathname==='/callback'){
   if(!session?.state||session.exp<Date.now()||session.state!==q.get('state')||q.get('iss')!==ISSUER)throw Error('state')
   sessions.delete(id)
   if(!q.get('code'))return go(res,home)
   const tokens=await request('/oauth/token',{method:'POST',body:new URLSearchParams({grant_type:'authorization_code',code:q.get('code'),code_verifier:session.verifier,redirect_uri,client_id:CLIENT_ID,client_secret:CLIENT_SECRET})})
   if(!tokens.access_token)throw Error('token')
   save({access:tokens.access_token},tokens.expires_in)
   return go(res,home)
  }
  if(pathname==='/logout'&&req.method==='POST'){save({},0);return go(res,ISSUER+'/oauth/logout')}
  if(pathname==='/me'||(pathname==='/feed'&&req.method==='POST')){
   res.setHeader('Content-Type','application/json')
   if(!session?.access||session.exp<Date.now())return res.end('{}')
   const user=await request('/userinfo',{headers:{Authorization:'Bearer '+session.access}})
   if(!user.sub)throw Error('profile')
   const key=ISSUER+'|'+user.sub
   if(pathname==='/feed')db.prepare('INSERT INTO pets VALUES (?,1) ON CONFLICT(subject) DO UPDATE SET fish=fish+1').run(key)
   return res.end(JSON.stringify({email:user.email,fish:db.prepare('SELECT fish FROM pets WHERE subject=?').get(key)?.fish||0}))
  }
  res.writeHead(404);res.end()
 }catch{save({},0);if(pathname==='/callback')return go(res,home+'?error=1');res.writeHead(401);res.end('{}')}
}).listen(Number(PORT),process.env.BIND||'127.0.0.1')
