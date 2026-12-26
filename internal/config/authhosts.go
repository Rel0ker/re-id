package config

// Жёстко заданные хосты продакшен-авторизации (TLS на edge).
var AuthHosts = map[string]struct{}{
	"id.re-l.ru":   {},
	"id-re.ru":     {},
	"id-re.online": {},
}

// CanonicalIssuerURL — стабильный issuer по умолчанию (основной домен).
const CanonicalIssuerURL = "https://id.re-l.ru"

// IsProdAuthHost сообщает, входит ли хост (без порта) в список прод-доменов.
func IsProdAuthHost(host string) bool {
	h := HostWithoutPort(host)
	_, ok := AuthHosts[h]
	return ok
}
