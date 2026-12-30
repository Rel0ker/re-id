import {External,Passkey} from "@/components/factors";
import { PasswordLoginForm } from "@/components/password-login-form";
import { EmailLoginForm } from "@/components/email-login-form";
import {cookies} from "next/headers";

import { getReidApiBase } from "@/lib/reid-api";

export default async function Connect({searchParams}:{searchParams:Promise<{client:string;expired?:string}>}){
 const {client,expired}=await searchParams;
 const pending=(await cookies()).get("reid_continue")?.value;
 const q=pending?new URLSearchParams(Buffer.from(pending,"base64url").toString("utf8")):null;
 if(expired || !client || q?.get("client_id")!==client) return <main className="mx-auto max-w-md space-y-4 p-8 text-slate-800"><h1 className="text-2xl font-bold">Начните вход заново</h1><p>Запрос входа истёк или открыт в другом браузере. Вернитесь в приложение, в котором начинали вход, и повторите попытку.</p></main>;
 const response=await fetch(getReidApiBase()+"/oauth/app?client="+encodeURIComponent(client),{cache:"no-store"});
 if(!response.ok)return <p>Приложение недоступно.</p>;
 const {name,methods,theme}=await response.json();
 const color=(x:unknown,fallback:string)=>typeof x==="string"&&/^#[a-f0-9]{6}$/i.test(x)?x:fallback;
 const all=Object.keys(methods).length===0;
 return <main className="grid min-h-screen place-items-center p-5 text-zinc-900" style={{background:color(theme?.background,"#f3f5fa")}}>
 <section className="w-full max-w-md space-y-5 rounded-3xl p-8 shadow-lg" style={{background:color(theme?.card_background,"#ffffff")}}>
 <strong style={{color:color(theme?.brand_color,"#154ce0")}}>ReID</strong>
 <h1 className="text-2xl font-bold break-words">Вход в {name}</h1>
 {(all||methods.email_magic_link)&&<EmailLoginForm embedded heading="Войти по почте" description="Для нового адреса создадим аккаунт после подтверждения почты." footer="Откройте письмо в этом же браузере, подтвердите вход и вернитесь к приложению. Если почтовый клиент открывает другой браузер, скопируйте ссылку сюда." extraBody={{client_id:client}}/>}
 {(all||methods.password)&&<details open={!all&&!methods.email_magic_link}><summary className="mb-4 cursor-pointer font-semibold">Войти по паролю</summary><PasswordLoginForm extraBody={{client_id:client}}/></details>}
 {(all||methods.passkeys)&&<Passkey/>}
        <External methods={methods}/>
 </section></main>
}
