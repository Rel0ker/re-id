"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
const btn="cursor-pointer rounded-xl bg-zinc-900 px-4 py-3 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50";
async function post(path:string,body:unknown){
 const r=await fetch("/oauth/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 if(!r.ok)throw Error("Проверка не пройдена");
 return r.json();
}
type KeyKind = "register" | "signin" | "mfa" | "manage";
function resume() {
  const app = new URLSearchParams(location.search).get("client");
  location.replace(app ? "/resume?client=" + encodeURIComponent(app) : "/resume");
}
async function performKey(kind: KeyKind, body: unknown = {}) {
  if (!window.PublicKeyCredential || !navigator.credentials) throw Error("Браузер не поддерживает ключи доступа.");
  const base = "passkey?kind=" + kind;
  const opts = await post(base + "&step=start", body);
  const key = kind === "register"
    ? await navigator.credentials.create({publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(opts.publicKey)})
    : await navigator.credentials.get({publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(opts.publicKey)});
  if (!(key instanceof PublicKeyCredential)) throw Error("Ключ не выбран.");
  return post(base + "&step=finish", key.toJSON());
}

export function Passkey({register=false,mfa=false,confirmKey=false,requireCode=false}:{
  register?:boolean;mfa?:boolean;confirmKey?:boolean;requireCode?:boolean;
}){
 const [msg,message]=useState("");
 const [busy,wait]=useState(false);
 const [code,setCode]=useState("");
 async function run(){
  wait(true);message("");
  try{
   if(register && confirmKey)await performKey("manage");
   const result=await performKey(register?"register":mfa?"mfa":"signin",register&&requireCode?{code}:{});
   if(register)location.reload();
   else if(result.otp){
    const app=new URLSearchParams(location.search).get("client");
    location.replace(app?"/second-factor?client="+encodeURIComponent(app):"/second-factor");
   }else resume();
  }catch{message(register&&requireCode?"Не удалось добавить ключ. Проверьте код и подтвердите создание ключа.":"Ключ не подтверждён. Попробуйте ещё раз или воспользуйтесь другим доступным способом входа.")}
  finally{wait(false)}
 }
 return <div className="my-4 space-y-3">
  {register&&requireCode&&<label className="block text-sm font-medium">Код из приложения для защиты добавления первого ключа
   <input className="mt-1 block w-full rounded-lg border p-3" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/>
  </label>}
  <button type="button" className={btn+" w-full"} disabled={busy||(requireCode&&!/^[0-9]{6}$/.test(code))} onClick={run}>
   {busy?"Подтверждение…":register?"Добавить ключ доступа":mfa?"Подтвердить ключом доступа":"Войти с ключом доступа"}
  </button>
  {!register&&<p className="text-sm text-zinc-500">Face ID, Touch ID, Windows Hello или аппаратный ключ.</p>}
  {msg&&<p role="status" className="text-sm text-red-700">{msg}</p>}
 </div>
}
type SecurityState={enabled:boolean;keys:number;admin:boolean;passkey_mfa:boolean};
type LoginFactors={totp:boolean;passkey:boolean};
export function Factors({login=false}:{login?:boolean}){
 const [state,set]=useState<SecurityState|null>(null);
 const [available,setAvailable]=useState<LoginFactors|null>(null);
 const [fallback,setFallback]=useState(false);
 const [secret,show]=useState("");
 const [code,edit]=useState("");
 const [err,error]=useState("");
 const [busy,wait]=useState(false);
 useEffect(()=>{
  let active=true;
  fetch(login?"/oauth/factor/options":"/oauth/security",{cache:"no-store"})
   .then(r=>{if(!r.ok)throw Error();return r.json()})
   .then(data=>{if(active){if(login)setAvailable(data);else set(data)}})
   .catch(()=>{if(active)error(login?"Запрос входа истёк. Начните вход заново.":"Войдите повторно.")});
  return()=>{active=false};
 },[login]);
 async function act(op:string){
  wait(true);error("");
  try{
   if(op==="clear"&&state?.admin&&state.keys>0)await performKey("manage");
   const result=await post(op==="clear"?"security":"factor",{op,code});
   if(op==="begin")show(result.secret);
   else if(login)resume();
   else location.reload();
  }catch{show("");edit("");error(login?"Код неверный или устарел. Начните вход заново.":"Не удалось выполнить действие. Проверьте подтверждение и повторите настройку.")}
  finally{wait(false)}
 }
 const showCode=login?!!available?.totp&&(!available.passkey||fallback):!!(secret||state?.enabled);
 return <div className="mt-6 space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900">
 <h2 className="text-xl font-semibold">{login?"Подтверждение входа":"Безопасность"}</h2>
 {login&&!available&&!err&&<p role="status" className="text-sm text-zinc-500">Определяем способы подтверждения…</p>}
 {login&&available?.passkey&&<>
  <Passkey mfa/>
  {available.totp&&<button type="button" className="text-sm underline underline-offset-4" onClick={()=>setFallback(v=>!v)}>{fallback?"Скрыть резервный код":"Использовать резервный код из приложения"}</button>}
 </>}
 {state&&<>
  <External link/>
  <div className="rounded-xl border border-zinc-200 p-4">
   <h3 className="font-semibold">Ключи доступа <span className="text-sm font-normal text-zinc-500">· {state.keys}</span></h3>
   <p className="mt-2 text-sm text-zinc-600">{state.admin?"Ключ доступа заменяет код двухфакторной защиты при входе администратора.":"Используйте ключ доступа для входа в ReID."}</p>
   {state.passkey_mfa&&<p className="mt-2 text-sm font-medium text-emerald-700">Подтверждение ключом включено</p>}
   <Passkey register confirmKey={state.admin&&state.keys>0} requireCode={state.admin&&state.keys===0&&state.enabled}/>
   {state.keys>0&&(state.admin&&!state.enabled
     ?<p className="text-sm text-zinc-500">Чтобы удалить все ключи, сначала настройте резервный TOTP.</p>
     :<button className="text-sm underline" disabled={busy} onClick={()=>confirm("Удалить все ключи доступа?")&&act("clear")}>Удалить все ключи</button>)}
  </div>
  <p>{state.passkey_mfa?"Резервный код TOTP":"Двухфакторная защита кодом"}: {state.enabled?"включен":"выключен"}</p>
  {!state.enabled&&!secret&&<button className={btn} disabled={busy} onClick={()=>act("begin")}>Настроить TOTP</button>}
 </>}
 {secret&&<p>Добавьте этот ключ в приложение-аутентификатор и сохраните резервную копию в защищённом месте.<code className="my-3 block break-all">{secret}</code></p>}
 {showCode&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void act(login?"verify":secret?"enable":"disable")}}>
 <label className="block">Код из приложения<input className="block w-full rounded-lg border p-3" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>edit(e.target.value)}/></label>
 <button disabled={busy} className={btn}>{login?"Войти":secret?"Включить защиту":"Отключить код"}</button></form>}
 {err&&<p role="alert" className="text-sm text-red-700">{err}</p>}{login&&<Link className="text-sm underline" href="/admin/login">Начать заново</Link>}
 </div>
}

export function External({link=false,methods={}}:{link?:boolean;methods?:Record<string,boolean>}){
 const [services,set]=useState<{id:string;name:string;method:string}[]>([]);
 useEffect(()=>{fetch("/oauth/providers").then(r=>r.json()).then(data=>set(data||[])).catch(()=>{})},[]);
 return <>{services.filter(v=>!Object.keys(methods).length||methods[v.method]).map(v=><form key={v.id} method="post" action={"/oauth/external/"+v.id} className="my-3 flex gap-3">
 {link&&<input type="hidden" name="link" value="yes"/>}
 <button className={btn}>{link?"Привязать":"Войти через"} {v.name}</button>
 {link&&<button className="underline" name="remove" value="yes">Отвязать</button>}
 </form>)}</>
}
