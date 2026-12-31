'use strict';
const theme=new URLSearchParams(location.search).get('theme');
document.documentElement.dataset.theme=theme==='dark'||theme==='light'
  ?theme:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
const host=new URLSearchParams(location.search).get('portal')==='folio'
  ? 'https://folio.re-l.ru' : 'https://lecto.clashcloud.dev';
const el=id=>document.getElementById(id);
const send=payload=>parent.postMessage({source:'reid-lecto',...payload},host);
let preferred='', touched=false;
document.addEventListener('pointerdown',()=>{touched=true});
document.addEventListener('focusin',()=>{touched=true});
let mode='password', popup, ready=false, auth, pending, captchaId, busy=false, captchaReady=false, choosing=false, setupTimer, checkPopup;
const report=message=>{el('info').textContent=message};
new ResizeObserver(()=>send({type:'height',height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)+6})).observe(document.querySelector('main'));
async function select(next){
  if(busy)return;
  mode=next;
  const magic=mode==='email';
  el('password').value='';
  el('password').disabled=el('label').hidden=magic;
  el('captcha').hidden=!magic;
  el('pass').setAttribute('aria-pressed',String(!magic));
  el('magic').setAttribute('aria-pressed',String(magic));
  el('submit').textContent=magic?'Получить ссылку':'Войти';
  report(magic?'Для нового адреса мы создадим профиль после подтверждения почты.':'Впервые здесь? Выберите «Ссылка на почту», чтобы создать профиль.');
  el('submit').disabled=magic && !captchaReady;
  if(!magic || captchaReady)return;
  try{
    const cfg=await (await fetch('/api/auth/idp-config',{cache:'no-store'})).json();
    if(!cfg.captcha_required && !cfg.smartcaptcha_site_key){captchaReady=true;return}
    if(!cfg.smartcaptcha_site_key)throw Error();
    if(!window.smartCaptcha)await new Promise((resolve,reject)=>{
      window.lectoCaptchaReady=resolve;
      const script=document.createElement('script');
      script.src='https://smartcaptcha.yandexcloud.net/captcha.js?render=onload&onload=lectoCaptchaReady';
      script.onerror=reject;document.head.appendChild(script);
    });
    if(captchaId===undefined)captchaId=window.smartCaptcha.render(el('captcha'),{sitekey:cfg.smartcaptcha_site_key,hl:'ru'});
    captchaReady=true;
  }catch{report('Проверка не загрузилась. Повторите попытку или откройте ReID отдельно.')}
  finally{el('submit').disabled=mode==='email' && !captchaReady}
}
el('pass').onclick=()=>select('password');
el('magic').onclick=()=>select('email');
const savedReport=message=>{el('saved-info').textContent=message;el('saved-info').hidden=!message};
const reset=()=>{preferred='';busy=false;choosing=false;clearTimeout(setupTimer);clearInterval(checkPopup);el('submit').disabled=mode==='email' && !captchaReady;el('sso').disabled=false;pending=null;auth=null;ready=false;el('saved').hidden=true;el('credentials').hidden=false;el('account-list').replaceChildren()};
function showAccounts(accounts,inline=false){
  choosing=true;clearTimeout(setupTimer);
  const buttons=accounts.map(account=>{
    const button=document.createElement('button');button.type='button';button.className='account-option';
    const avatar=document.createElement('span');avatar.className='account-avatar';avatar.textContent=account.email[0].toUpperCase();
    const content=document.createElement('span'),email=document.createElement('strong'),meta=document.createElement('small');
    email.textContent=account.email;meta.textContent=account.detail;content.append(email,meta);button.append(avatar,content);
    button.onclick=()=>{
      if(inline){if(!busy){preferred=account.id;begin('sso')}return}
      try{if(!popup.chooseReidAccount(account.id))throw Error();savedReport('Входим в Folio…');button.disabled=true}catch{reset();savedReport('Окно ReID закрыто. Выберите аккаунт ещё раз.')}
    };return button;
  });
  el('account-list').replaceChildren(...buttons);el('saved').hidden=false;el('credentials').hidden=true;
  savedReport('Выберите аккаунт для входа в Folio.');
  if(inline)return;
  try{window.focus()}catch{}
  checkPopup=setInterval(()=>{if(popup?.closed){reset();savedReport('Окно ReID закрыто. При необходимости выберите аккаунт ещё раз.')}},900);
}
el('other').onclick=()=>{if(busy&&!choosing)return;try{popup?.close()}catch{}reset();savedReport('');el('email').focus()};
function fail(){
  if(!busy)return;
  try{if(popup?.location.origin===location.origin)popup.close()}catch{}
  reset();savedReport('');report('Вход не завершён. Повторите попытку или откройте ReID отдельно.');
}
async function proceed(){
  if(!busy || !auth || !ready || !pending)return;
  try{
    if(popup.location.origin!==location.origin || popup.location.pathname!=='/embed/lecto/confirm')throw Error();
    const method=pending;
    pending=null;
    const fields={};
    if(method!=='sso')fields.email=el('email').value.trim().toLowerCase();
    if(method==='password'){fields.password=el('password').value;el('password').value=''}
    if(method==='email' && captchaId!==undefined)fields.smart_token=window.smartCaptcha.getResponse(captchaId);
    // Both contexts are ReID. Parent messages never contain credentials.
    const result=await popup.startReid(auth,method,fields,preferred);
    const status=result?.status;
    preferred='';
    if(status==='selected'){clearTimeout(setupTimer);savedReport('Входим в Folio…');checkPopup=setInterval(()=>{if(popup?.closed)reset()},900);return}
    if(status==='accounts'){showAccounts(result.accounts);return}
    if(status==='empty'){try{popup.close()}catch{}reset();savedReport('Нет сохранённых аккаунтов. Войдите по паролю или ссылке на почту.');return}
    if(status==='sent')report('Проверьте почту и откройте ссылку в этом браузере.');
    if(status==='failed')report('Не удалось войти. Проверьте данные и повторите попытку.');
    if(method==='email' && captchaId!==undefined)window.smartCaptcha.reset(captchaId);
    reset();
  }catch{fail()}
}
window.addEventListener('message',e=>{
  if(!busy)return;
  if(e.origin===host && e.source===parent && e.data?.source==='lecto' && e.data.type==='authorize'){
    if(!e.data.url)return fail();
    auth=e.data.url;proceed();
  }
  if(e.origin===location.origin && e.source===popup && e.data==='reid-lecto-ready'){ready=true;proceed()}
  if(e.origin===location.origin && e.source===popup && e.data==='reid-lecto-submitting'){savedReport('Входим в Folio…');for(const button of el('account-list').querySelectorAll('button'))button.disabled=true}
});
function begin(method){
  if(busy)return;
  if(method==='email' && (!captchaReady || (captchaId!==undefined && !window.smartCaptcha.getResponse(captchaId))))return report('Подтвердите проверку SmartCaptcha.');
  popup=window.open('/embed/lecto/confirm?theme='+document.documentElement.dataset.theme,'_blank','popup,width=500,height=680');
  if(!popup){preferred='';return savedReport('Разрешите всплывающее окно ReID или откройте вход отдельно.')}
  busy=true;choosing=false;pending=method;el('submit').disabled=true;el('sso').disabled=true;savedReport(method==='sso'?'Проверяем сохранённые аккаунты…':'');
  report('Завершите вход в окне ReID.');
  send({type:'start'});
  const current=popup;
  setupTimer=setTimeout(()=>{if(busy && !choosing && popup===current)fail()},30000);
}
document.querySelector('form').onsubmit=e=>{e.preventDefault();begin(mode)};
el('sso').onclick=()=>begin('sso');
async function loadAccounts(){
  try{
    const reply=await fetch('/oauth/folio-accounts',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Folio-Widget':'1'}});
    if(!reply.ok)return;
    const accounts=await reply.json();
    if(touched||busy||choosing||el('email').value||el('password').value)return;
    if(Array.isArray(accounts)&&accounts.length&&accounts.length<=8&&accounts.every(a=>a.id&&a.email))showAccounts(accounts,true);
  }catch{ /* The manual SSO button also works with third-party cookies disabled. */ }
}
loadAccounts();
