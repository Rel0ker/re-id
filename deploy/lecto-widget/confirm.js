'use strict';
const theme=new URLSearchParams(location.search).get('theme');
document.documentElement.dataset.theme=theme==='dark'||theme==='light'
  ?theme:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
const client='rid_563479f5a0bd448ca679129654d9fb33';
const state=document.getElementById('state');
document.getElementById('back').onclick=()=>window.close();
let used=false, selected=false, authorizeURL, choices=[];
function trustedOpener(){
  try{return opener && opener.location.origin===location.origin && opener.location.pathname==='/embed/lecto/login'}catch{return false}
}
function accountButton(account){
  const button=document.createElement('button');button.type='button';button.className='account-option';
  const avatar=document.createElement('span');avatar.className='account-avatar';avatar.textContent=account.email[0].toUpperCase();
  const content=document.createElement('span'),email=document.createElement('strong'),meta=document.createElement('small');
  email.textContent=account.email;meta.textContent=account.detail;content.append(email,meta);button.append(avatar,content);
  button.onclick=()=>window.chooseReidAccount(account.id);return button;
}
window.chooseReidAccount=function(id){
  if(selected || !trustedOpener() || !authorizeURL || !choices.some(account=>account.id===id))return false;
  selected=true;state.textContent='Подтверждаем выбранный аккаунт…';
  opener.postMessage('reid-lecto-submitting',location.origin);
  const form=document.createElement('form');form.method='POST';form.action=authorizeURL.href;
  const input=document.createElement('input');input.type='hidden';input.name='account';input.value=id;
  form.append(input);document.body.append(form);form.submit();
  return true;
};
async function savedAccounts(auth){
  const flow=await fetch(auth,{cache:'no-store',credentials:'same-origin'});
  if(!flow.ok)throw Error();
  const final=new URL(flow.url);
  if(final.origin!==location.origin)throw Error();
  if(final.pathname==='/connect')return [];
  if(final.pathname!=='/oauth/authorize')throw Error();
  const parsed=new DOMParser().parseFromString(await flow.text(),'text/html');
  const accounts=[...parsed.querySelectorAll('form button[name="account"]')].map(button=>({
    id:button.value,email:button.querySelector('b')?.textContent?.trim()||'',
    detail:button.querySelector('small')?.textContent?.trim()||''
  }));
  if(!accounts.length || accounts.length>8 || accounts.some(a=>! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a.id) || !a.email || a.email.length>254))throw Error();
  return accounts;
}
window.startReid=async function(url,method,fields,preferred){
  if(used || !trustedOpener())throw Error();
  used=true;
  const auth=new URL(url),q=auth.searchParams;
  const portal=new URLSearchParams(opener.location.search).get('portal')==='folio'
    ? 'https://folio.re-l.ru' : 'https://lecto.clashcloud.dev';
  if(auth.origin!==location.origin || auth.pathname!=='/oauth/authorize' ||
    q.get('client_id')!==client || q.get('redirect_uri')!==portal+'/auth/partner/callback' ||
    q.get('code_challenge_method')!=='S256' || q.get('scope')!=='openid email')throw Error();
  authorizeURL=auth;
  if(method==='sso'){
    choices=await savedAccounts(auth);
    if(!choices.length){state.textContent='Нет сохранённых аккаунтов. Войдите в Folio.';return {status:'empty'}}
    if(preferred && choices.some(a=>a.id===preferred) && window.chooseReidAccount(preferred))return {status:'selected'};
    state.textContent='Выберите аккаунт для Folio здесь или на странице входа.';
    document.getElementById('account-list').replaceChildren(...choices.map(accountButton));
    return {status:'accounts',accounts:choices};
  }
  state.textContent='Проверяем данные…';
  // Always start a new login when credentials are entered — an existing session
  // must not silently replace the account the user just entered.
  const flow=await fetch(auth,{method:'POST',body:new URLSearchParams({accept:'add'}),
    cache:'no-store',credentials:'same-origin'});
  if(!flow.ok || new URL(flow.url).origin!==location.origin || new URL(flow.url).pathname!=='/connect')throw Error();
  const magic=method==='email';
  const res=await fetch(magic?'/api/auth/email/send':'/api/auth/password/login',{
    method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify({...fields,client_id:client})
  });
  const result=await res.json();
  if(!res.ok || !result.ok){
    state.textContent=res.status===429?'Слишком много попыток. Повторите позже.':
      magic?'Не удалось отправить письмо. Повторите проверку.':'Не удалось войти. Проверьте почту и пароль.';
    return {status:'failed'};
  }
  if(magic){
    state.textContent='Откройте ссылку из письма в этом же браузере. После подтверждения вернитесь к Folio.';
    return {status:'sent'};
  }
  location.replace('/resume?client='+encodeURIComponent(client));
  return {status:'submitted'};
};
if(trustedOpener())opener.postMessage('reid-lecto-ready',location.origin);
