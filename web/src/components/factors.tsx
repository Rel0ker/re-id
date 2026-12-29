"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
const btn="cursor-pointer rounded-xl bg-zinc-900 px-4 py-3 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50";
async function post(path:string,body:unknown){
 const r=await fetch("/oauth/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 if(!r.ok)throw Error("Проверка не пройдена");
 return r.json();
}
export function Passkey({register=false}:{register?:boolean}){
 const [msg,message]=useState("");
 const [busy,wait]=useState(false);
 async function run(){
 wait(true);message("");
 try{
 const base="passkey?kind="+(register?"register":"signin");
 const opts=await post(base+"&step=start",{});
 const key=register?await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(opts.publicKey)}):await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(opts.publicKey)});
 if(!(key instanceof PublicKeyCredential))throw Error();
 const data=await post(base+"&step=finish",key.toJSON());
 if(register)location.reload();else location.assign(data.otp?"/second-factor":"/resume");
 }catch{message("Ключ не подтверждён. Используйте актуальный браузер с поддержкой Passkeys.")}finally{wait(false)}
 }
 return <div className="my-4"><button className={btn} disabled={busy} onClick={run}>{register?"Добавить ключ доступа":"Войти с ключом доступа"}</button><p role="status" className="mt-1 text-sm">{msg}</p></div>
}
export function Factors({login=false}:{login?:boolean}){
 const [state,set]=useState<{enabled:boolean;keys:number}|null>(null);
 const [secret,show]=useState("");
 const [code,edit]=useState("");
 const [err,error]=useState("");
 const [busy,wait]=useState(false);
 useEffect(()=>{if(!login)fetch("/oauth/security").then(r=>{if(!r.ok)throw Error();return r.json()}).then(set).catch(()=>error("Войдите повторно."))},[login]);
 async function act(op:string){
 wait(true);error("");
 try{
 const result=await post(op==="clear"?"security":"factor",{op,code});
 if(op==="begin")show(result.secret);
 else if(login){
   const app=new URLSearchParams(location.search).get("client");
   location.replace(app?"/resume?client="+encodeURIComponent(app):"/resume");
 }
 else location.reload()
 }catch{show("");edit("");error(login?"Код неверный или устарел. Начните вход заново.":"Не удалось выполнить действие. Проверьте код и повторите настройку.")}finally{wait(false)}
 }
 return <div className="mt-6 space-y-4 rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900">
 <h2 className="text-xl font-semibold">{login?"Подтверждение входа":"Безопасность"}</h2>
 {state&&<External link/>}
 {state&&<><p>Ключей доступа — {state.keys}</p><Passkey register/>{state.keys>0&&<button className="text-sm underline" onClick={()=>confirm("Удалить все ключи доступа?")&&act("clear")}>Удалить все ключи</button>}
 <p>Двухфакторная защита {state.enabled?"включена":"выключена"}</p>
 {!state.enabled&&!secret&&<button className={btn} disabled={busy} onClick={()=>act("begin")}>Настроить TOTP</button>}</>}
 {secret&&<p>Добавьте этот ключ в приложение-аутентификатор и сохраните резервную копию в защищённом месте. Без него восстановление входа недоступно.<code className="my-3 block break-all">{secret}</code></p>}
 {(login||secret||state?.enabled)&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void act(login?"verify":secret?"enable":"disable")}}>
 <label className="block">Код из приложения<input className="block w-full rounded-lg border p-3" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>edit(e.target.value)}/></label>
 <button disabled={busy} className={btn}>{login?"Войти":secret?"Включить защиту":"Отключить защиту"}</button></form>}
 <p role="alert">{err}</p>{login&&<Link className="underline" href="/admin/login">Начать заново</Link>}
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
