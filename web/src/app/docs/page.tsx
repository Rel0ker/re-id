import Link from "next/link";
export default function Docs(){
 return <main className="mx-auto max-w-3xl space-y-6 p-8 text-zinc-800">
 <Link href="/" className="font-bold text-blue-700">ReID</Link>
 <h1 className="text-4xl font-semibold">Вход через ReID</h1>
 <p>Для серверных приложений используйте Authorization Code и PKCE с S256. В браузере не должно быть секрета клиента.</p>
 <h2 className="text-2xl font-semibold">1. Зарегистрируйте сайт</h2>
 <p>В разделе <Link className="underline" href="/admin/apps">Приложения</Link> укажите точный HTTPS-адрес возврата, например https://app.example.org/callback. Включите вход по почте. Сохраните Client ID и одноразово показанный Client Secret в настройках сервера.</p>
 <h2 className="text-2xl font-semibold">2. Настройте клиент</h2>
 <a className="block break-all underline" href="/.well-known/openid-configuration">https://id-re.ru/.well-known/openid-configuration</a>
 <p>Создайте случайные state, nonce и code_verifier для каждого входа. Сохраните их в сессии. Отправьте пользователя на /oauth/authorize с response_type=code, client_id, redirect_uri, state, nonce, scope=openid email profile, code_challenge_method=S256 и code_challenge. Для обновления токенов запросите также offline_access.</p>
 <h2 className="text-2xl font-semibold">3. Получите профиль</h2>
 <p>После проверки state и iss обменяйте code через POST /oauth/token в формате form-urlencoded с Basic Auth, grant_type=authorization_code, redirect_uri и code_verifier. Проверьте подпись ID-токена по JWKS, issuer, audience, срок действия и nonce через OIDC-библиотеку.</p>
 <p>Для /userinfo передайте Access Token в заголовке Authorization как Bearer. Ключ пользователя — пара iss и sub. При обновлении заменяйте refresh_token новым. Для выхода удалите локальную сессию и откройте /oauth/logout.</p>
 <a className="block text-blue-700" href="https://github.com/Rel0ker/re-id/tree/main/examples/pet">Исходники демосайта на Node.js ↗</a>
 </main>
}
