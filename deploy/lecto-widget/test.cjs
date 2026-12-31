const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const base=process.env.FOLIO_DIRECT==='1'?'https://folio.re-l.ru':'https://lecto.clashcloud.dev';
const id=process.env.REID_ONLINE==='1'?'https://id-re.online':'https://id-re.ru';
const client='rid_563479f5a0bd448ca679129654d9fb33';
const first='11111111-1111-4111-8111-111111111111',second='22222222-2222-4222-8222-222222222222';
const auth=id+'/oauth/authorize?'+new URLSearchParams({client_id:client,redirect_uri:base+'/auth/partner/callback',scope:'openid email',code_challenge_method:'S256',state:'test'});
const widget=__dirname;
(async()=>{
 const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL || 'chrome',headless:true,args:['--host-resolver-rules=MAP id-re.ru 127.0.0.1, MAP lecto.clashcloud.dev 127.0.0.1, MAP id-re.online 127.0.0.1, MAP folio.re-l.ru 127.0.0.1']});
 try {
 for(const mode of (process.argv.length>2?process.argv.slice(2):['inline','other','saved','empty','password','email','popup'])){
  const ctx=await browser.newContext({viewport:{width:mode==='saved'?380:1280,height:840},serviceWorkers:'block'});
  ctx.setDefaultTimeout(10000);let chosen,typed,forced=false;
  await ctx.route('**/*',async r=>{
   const req=r.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===base){
    if(p==='/auth/partner/callback')return r.fulfill({contentType:'text/html',body:'<h1>Authorized</h1>'});
    assert.equal(req.method(),'GET');
    return r.fulfill({contentType:'text/html',body:`<iframe title="ReID" src="${id}/embed/lecto/login?theme=dark${base==='https://folio.re-l.ru'?'&portal=folio':''}" style="border:0;width:100%;height:800px"></iframe><script>window.addEventListener('message',e=>{if(e.origin===${JSON.stringify(id)} && e.data?.type==='start')e.source.postMessage({source:'lecto',type:'authorize',url:${JSON.stringify(auth)}},e.origin);if(e.data?.accounts || e.data?.email)throw Error('identity leak')})</script>`});
   }
   if(url.origin!==id)return r.abort();
   if(p.startsWith('/embed/lecto/')){
    const name=p.split('/').pop();const file=name==='login'?'index.html':name==='confirm'?'confirm.html':name;
    const csp=name==='confirm'?"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self' https://lecto.clashcloud.dev https://folio.re-l.ru; frame-ancestors 'none'":"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors https://lecto.clashcloud.dev https://folio.re-l.ru";
    if(mode!=='inline'&&mode!=='saved'&&mode!=='popup'&&name==='confirm'){
      const html=require('fs').readFileSync(path.join(widget,file),'utf8').replace('<script src="/embed/lecto/confirm.js">','<script src="/embed/lecto/test-mock.js"></script><script src="/embed/lecto/confirm.js">');
      return r.fulfill({contentType:'text/html',body:html,headers:{'Content-Security-Policy':csp}});
    }
    if(name==='test-mock.js')return r.fulfill({contentType:'application/javascript',body:`(()=>{const original=window.fetch.bind(window);window.fetch=async (input,opts)=>{const u=new URL(input,location.href);if(u.pathname==='/oauth/authorize'&&(${JSON.stringify(mode)}==='empty'||opts?.method==='POST')){if(opts?.method==='POST'&&opts.body.get('accept')==='add')window.__forced=true;return {ok:true,url:location.origin+'/connect'}}return original(input,opts)}})();`});
    if(name==='ui.js')return r.fulfill({contentType:'application/javascript',body:require('fs').readFileSync(path.join(widget,file),'utf8').replace('}catch{fail()}','}catch(e){console.error("flow",e);fail()}'),headers:{'Content-Security-Policy':csp}});
    return r.fulfill({path:path.join(widget,file),headers:{'Content-Security-Policy':csp}});
   }
   if(p==='/oauth/folio-accounts'){
    assert.equal(req.method(),'POST');assert.equal(req.headers()['x-folio-widget'],'1');
    return r.fulfill({json:['inline','other'].includes(mode)?[{id:second,email:'second@example.test',detail:'Lecto'}]:[]});
   }
   if(p==='/oauth/authorize'){
    if(req.method()==='POST'){
     const f=new URLSearchParams(req.postData());
     if(f.get('accept')==='add'){forced=true;return r.fulfill({status:303,headers:{location:'/connect'}})}
     chosen=f.get('account');return r.fulfill({contentType:'text/html',body:'<h1>Authorized</h1>'});
    }
    if(mode==='empty')return r.fulfill({status:303,headers:{location:'/connect'}});
    return r.fulfill({contentType:'text/html',body:`<form><button name="account" value="${first}"><b>first@example.test</b><small>Lecto · Текущий аккаунт</small></button><button name="account" value="${second}"><b>second@example.test</b><small>Lecto</small></button></form>`});
   }
   if(p==='/connect')return r.fulfill({contentType:'text/html',body:'Connect'});
   if(p==='/api/auth/idp-config')return r.fulfill({json:{captcha_required:false}});
   if(p==='/api/auth/password/login'||p==='/api/auth/email/send'){typed=req.postDataJSON();forced=await req.frame().evaluate(()=>window.__forced===true);return r.fulfill({json:{ok:true}})}
   if(p==='/resume')return r.fulfill({contentType:'text/html',body:'Resume'});
   return r.abort();
  });
  ctx.on('page',p=>{p.on('pageerror',err=>console.log('pageerror',err.message));p.on('console',m=>{if(m.type()==='error')console.log(m.text())})});const page=await ctx.newPage();await page.goto(base);
  const frame=page.frameLocator('iframe');
  if(mode==='password'||mode==='email'){
   if(mode==='email')await frame.locator('#magic').click();
   await frame.locator('#email').fill('new@example.test');
   if(mode==='password')await frame.locator('#password').fill('synthetic-password');
  }
  if(mode==='inline'||mode==='other'){
   const account=frame.getByRole('button',{name:/second@example.test/});
   await account.waitFor();assert.equal(ctx.pages().length,1);
   if(mode==='other'){
    await frame.locator('#other').click();assert(await frame.locator('#credentials').isVisible());
   }else{
    const launch=ctx.waitForEvent('page');await account.click();const win=await launch;
    await win.getByText('Authorized').waitFor();assert.equal(chosen,second);
   }
   console.log(mode+' OK');await ctx.close();continue;
  }
  const launched=ctx.waitForEvent('page');
  await frame.locator(mode==='password'||mode==='email'?'#submit':'#sso').click();
  const pop=await launched;
  if(mode==='saved'||mode==='popup'){
   await frame.getByRole('button',{name:/second@example.test/}).waitFor();
   assert.equal(await frame.locator('#account-list button').count(),2);
   assert.equal(await frame.locator('#credentials').isVisible(),false);
   const target=mode==='saved'?frame:pop;
   await target.getByRole('button',{name:/second@example.test/}).click();
   await pop.getByText('Authorized').waitFor();
   assert.equal(chosen,second);
  }else if(mode==='empty'){
   await frame.getByText(/Нет сохранённых/).waitFor().catch(async e=>{console.log('frame:',await frame.locator('body').innerText());console.log('pop:',pop.isClosed()?'closed':await pop.locator('body').innerText());throw e});
   assert(await frame.locator('#credentials').isVisible());
  }else{
   if(mode==='password')await pop.getByText('Resume').waitFor();
   else await pop.getByText(/Откройте ссылку/).waitFor();
   assert(forced);assert.equal(typed.email,'new@example.test');assert.equal(typed.client_id,client);
   if(mode==='password')assert.equal(typed.password,'synthetic-password');
  }
  console.log(mode+' OK');await ctx.close();
 }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
