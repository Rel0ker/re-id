// Server-side OAuth 2 client. Save the transaction in the browser's server session.
import {randomBytes,createHash} from 'node:crypto'
const issuer='https://id-re.ru'
const random=()=>randomBytes(32).toString('base64url')
async function request(path,init){
 const res=await fetch(issuer+path,{...init,redirect:'error',signal:AbortSignal.timeout(10000)})
 if(!res.ok)throw Error('ReID HTTP '+res.status)
 return res.json()
}
export class ReID{
 constructor(clientId,secret,redirectUri){
  this.client_id=clientId
  this.client_secret=secret
  this.redirect_uri=redirectUri
 }
 begin(){
  const state=random(),verifier=random()
  const url=issuer+'/oauth/authorize?'+new URLSearchParams({
   client_id:this.client_id,redirect_uri:this.redirect_uri,state,
   response_type:'code',scope:'openid email profile',code_challenge_method:'S256',
   code_challenge:createHash('sha256').update(verifier).digest('base64url')
  })
  return {url,transaction:{state,verifier,expires:Date.now()+600000}}
 }
 async finish(query,txn){
  if(!txn?.state||txn.expires<Date.now()||query.iss!==issuer||txn.state!==query.state||!query.code)throw Error('Invalid callback')
  const body=new URLSearchParams({client_id:this.client_id,client_secret:this.client_secret,
   redirect_uri:this.redirect_uri,code:query.code,code_verifier:txn.verifier,grant_type:'authorization_code'})
  delete txn.state
  const tokens=await request('/oauth/token',{method:'POST',body})
  const profile=await request('/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}})
  if(!profile.sub)throw Error('Missing subject')
  return {...profile,iss:issuer}
 }
}
