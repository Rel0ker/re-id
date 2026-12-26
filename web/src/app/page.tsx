import Link from "next/link";
export default function Home(){
 return <main className="min-h-screen bg-[#f2f5fc] text-[#12223b] px-5 py-10">
 <div className="mx-auto max-w-4xl"><header className="flex items-center justify-between"><b className="text-3xl tracking-tighter text-blue-700">ReID</b><Link href="/admin/login" className="rounded-full bg-white px-5 py-3 font-semibold">Войти</Link></header>
 <section className="py-16 md:py-24"><h1 className="text-5xl font-semibold tracking-tight md:text-7xl">Один аккаунт<br/>для ваших сервисов</h1>
 <p className="my-7 max-w-lg text-lg text-slate-600">Добавьте вход по почте или паролю на свой сайт. Подключите приложение через OpenID Connect и настройте страницу входа.</p>
 <div className="flex flex-wrap gap-3"><Link className="rounded-2xl bg-blue-700 px-6 py-4 font-semibold text-white" href="/admin/register">Создать организацию</Link><Link href="/docs" className="rounded-2xl bg-white px-6 py-4 font-semibold">Документация</Link></div></section>
 <a className="block rounded-3xl bg-[#ffe49e] p-8 text-[#40261d]" href="/pet/"><b className="text-sm uppercase tracking-wide">Демо · Кекс</b><h2 className="mt-2 text-3xl font-semibold">Покормить кота ↗</h2><p className="mt-3">Попробуйте вход через ReID. Кекс запомнит, сколько рыбок вы ему дали.</p></a>
 </div></main>
}
