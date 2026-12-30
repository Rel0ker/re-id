# Вход Folio через два адреса ReID

Для одной базы и одного набора ключей остаётся единый issuer https://id-re.ru. Зеркало меняет только маршрут браузера. Адрес серверного обмена кода и идентификаторы пользователей остаются прежними. По умолчанию зеркало выключено.

## Подготовка при отдельном выпуске

1. Убедиться, что домены id-re.online и folio.re-l.ru принадлежат владельцам сервисов и на них нет сторонних приложений. До этого не расширять доверенные адреса и не включать флаг.
2. Создать HTTPS-хост id-re.online по deploy/nginx-online.conf.example, подставив адрес сервера и сертификат. Задать доверенные диапазоны Cloudflare в reid-trusted-cloudflare.conf. Использовать Cloudflare Proxied, Full (strict), отключить кэш HTML, API, OAuth и виджета. Прямой id-re.ru оставить доступным. Для основного хоста добавить маршрут /.well-known/webauthn из deploy/nginx.conf. Не заменять работающий конфиг целиком.
3. Подключить оба хоста к одним Go и Next.js. Параметры PUBLIC_ISSUER_URL и MAIL_PUBLIC_WEB_URL остаются https://id-re.ru. Внутренний адрес API для Next.js — http://reid-api:8080. Добавить id-re.online в разрешённые домены SmartCaptcha.
4. После проверки TLS у folio.re-l.ru (DNS only) добавить в приложение Folio точный https://folio.re-l.ru/auth/partner/callback, сохранив https://lecto.clashcloud.dev/auth/partner/callback.
5. Включить REID_MIRRORS_ENABLED=true в Go. Установить виджет для каждого виртуального хоста через deploy/lecto-widget/install.py с REID_MIRRORS_ENABLED=true и REID_WIDGET_HOST равным id-re.ru или id-re.online. Перед установкой сверить путь конфигурации с FastPanel. Проверить ответы discovery и CSP, затем включить флаг в Folio.

Cookie и выбор сохранённых аккаунтов привязаны к каждому домену. Ссылка из письма открывается на домене начала входа в том же браузере. Для ключей доступа используется прежний RP ID id-re.ru и Related Origin Requests. Если браузер не поддерживает эту проверку или не видит id-re.ru, выбрать прямой вход или уже настроенный резервный фактор. Не отключать MFA. Внешние OAuth-провайдеры сохраняют канонические callback и в сценарий зеркала Folio не входят.

Для проверки запустить go test ./... и тест deploy/lecto-widget/test.cjs с PLAYWRIGHT_MODULE, перебрав FOLIO_DIRECT=0/1 и REID_ONLINE=0/1. Для отката сначала отключить флаг в Folio, затем в Go и вернуть прежние разрешённые адреса виджета.
