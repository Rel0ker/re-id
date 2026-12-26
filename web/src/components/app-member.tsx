"use client";
import {useEffect,useState} from "react";
export function AppMember(){
 const [apps,set]=useState<{id:string;name:string}[]>([]);
 const [status,message]=useState("");
 useEffect(()=>{fetch("/api/auth/apps").then(r=>r.json()).then(data=>set(data.applications||[])).catch(()=>message("Нет доступа к приложениям"))},[]);
 if(!apps.length)return null;
 return <form className="my-6 space-y-3 rounded-xl border border-zinc-200 p-5" onSubmit={async e=>{
 e.preventDefault();
 const data=Object.fromEntries(new FormData(e.currentTarget));
 message("Сохраняем…");
 try{
 const r=await fetch("/oauth/member",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
 message(r.ok?"Роль сохранена. Пользователь может войти по почте.":"Не удалось сохранить роль.");
 }catch{message("Нет связи с сервером.")}
 }}>
 <h2 className="font-semibold">Добавить пользователя или изменить роль</h2>
 <p className="text-sm">Роль действует только в выбранном приложении. Письмо отправится, когда пользователь запросит вход.</p>
 <div className="flex flex-wrap gap-3">
 <select aria-label="Приложение" className="rounded-lg border p-2" name="app">{apps.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
 <input type="email" name="email" className="rounded-lg border p-2" required placeholder="Email"/>
 <select name="role" aria-label="Роль" className="rounded-lg border p-2"><option value="user">Пользователь</option><option value="admin">Администратор</option><option value="platform_admin">Администратор платформы</option></select>
 <button className="rounded-lg bg-zinc-900 p-2 px-4 text-white">Сохранить</button>
 </div><p role="status">{status}</p>
 </form>
}
