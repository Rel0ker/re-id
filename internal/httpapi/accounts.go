package httpapi

import (
	"html/template"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

const accountCookie = "reid_accounts"
const accountMaxAge = 90 * 24 * 60 * 60
const accountLimit = 8

var sessionTokenPattern = regexp.MustCompile("^[a-f0-9]{64}$")

func accountTokens(r *http.Request, first, exclude string) []string {
	tokens := []string{}
	seen := map[string]bool{}
	for _, token := range append([]string{first, cookie(r, "reid_session")}, strings.Split(cookie(r, accountCookie), ".")...) {
		if len(tokens) == accountLimit {
			break
		}
		if token != exclude && sessionTokenPattern.MatchString(token) && !seen[token] {
			seen[token] = true
			tokens = append(tokens, token)
		}
	}
	return tokens
}

func (p *provider) saveAccounts(w http.ResponseWriter, tokens []string) {
	p.saveFolioIndex(w, tokens)
	age := accountMaxAge
	if len(tokens) == 0 {
		age = -1
	}
	p.set(w, accountCookie, strings.Join(tokens, "."), age)
}

func (p *provider) activateAccount(w http.ResponseWriter, r *http.Request, token string, age int) {
	p.set(w, "reid_session", token, age)
	p.saveAccounts(w, accountTokens(r, token, ""))
}

func (p *provider) forgetAccount(w http.ResponseWriter, r *http.Request) {
	p.saveAccounts(w, accountTokens(r, "", cookie(r, "reid_session")))
	p.set(w, "reid_session", "", -1)
}

type savedAccount struct {
	SID, UID          uuid.UUID
	Email, Org, Token string
	Expires           time.Time
	Active            bool
}

// Every candidate is checked against the database, including expiry, verification,
// organization, application membership and the application's login-method policy.
func (p *provider) savedAccounts(r *http.Request, org, app uuid.UUID, admin bool, methods map[string]bool) []savedAccount {
	tokens := accountTokens(r, "", "")
	hashes := make([]string, len(tokens))
	for i, token := range tokens {
		hashes[i] = digest(token)
	}
	return p.lookupAccounts(r, org, app, admin, methods, hashes, tokens)
}

func (p *provider) lookupAccounts(r *http.Request, org, app uuid.UUID, admin bool, methods map[string]bool, hashes, tokens []string) []savedAccount {
	accounts := []savedAccount{}
	seen := map[uuid.UUID]bool{}
	for i, hash := range hashes {
		var a savedAccount
		var method string
		var privileged bool
		err := p.Pool.QueryRow(r.Context(), `SELECT s.id,u.id,u.email,o.name,s.expires_at,s.method,
    EXISTS(SELECT FROM application_memberships WHERE application_id=$3 AND user_id=u.id AND app_role IN ('admin','platform_admin'))
    FROM sessions s JOIN users u ON u.id=s.user_id JOIN organizations o ON o.id=u.org_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND ($2::uuid='00000000-0000-0000-0000-000000000000' OR u.org_id=$2) AND u.email_verified`,
			hash, org, app).Scan(&a.SID, &a.UID, &a.Email, &a.Org, &a.Expires, &method, &privileged)
		if err != nil || (admin && !privileged) || (len(methods) > 0 && !methods[method]) {
			continue
		}
		if seen[a.UID] {
			continue
		}
		seen[a.UID] = true
		if tokens != nil {
			a.Token = tokens[i]
			a.Active = tokens[i] == cookie(r, "reid_session")
		}
		accounts = append(accounts, a)
	}
	return accounts
}

func selectedAccount(accounts []savedAccount, sid string) (savedAccount, bool) {
	for _, a := range accounts {
		if a.SID.String() == sid {
			return a, true
		}
	}
	return savedAccount{}, false
}

var accountChooser = template.Must(template.New("accounts").Parse(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ReID · Выбор аккаунта</title>
<style>*{box-sizing:border-box}body{background:#f5f5f5;color:#18181b;font:16px/1.5 system-ui;margin:8vh auto;padding:20px;max-width:460px}main{background:white;border:1px solid #e4e4e7;border-radius:24px;padding:28px;overflow-wrap:anywhere}h1{font-size:24px;line-height:1.2;margin:16px 0}p,small{color:#71717a}button{font:inherit;cursor:pointer;width:100%;border:1px solid #e4e4e7;background:white;color:#18181b;border-radius:12px;padding:13px 15px;margin-top:8px;text-align:left}button:hover{background:#f4f4f5}button:focus-visible{outline:2px solid #52525b;outline-offset:2px}small{display:block;font-size:13px}button.primary{background:#18181b;color:white;text-align:center}button.cancel{text-align:center;border:0;color:#71717a}strong{font-size:20px}</style>
<main><strong>ReID</strong><h1>Выберите аккаунт</h1>{{if .App}}<p>Для входа в «{{.App}}» · {{.Host}}</p><p><small>Доступ: {{.Scope}}</small></p>{{else}}<p>Переключение между сохранёнными аккаунтами.</p>{{end}}
<form method="post">{{range .Accounts}}<button name="account" value="{{.SID}}"><b>{{.Email}}</b><small>{{.Org}}{{if .Active}} · Текущий аккаунт{{end}}</small></button>{{end}}
<button class="primary" name="accept" value="add">Войти в другой аккаунт</button>{{if .App}}<button class="cancel" name="accept" value="no">Отмена</button>{{end}}</form></main></html>`))

func (p *provider) accounts(w http.ResponseWriter, r *http.Request) {
	if r.Method == "POST" && r.PostFormValue("accept") == "add" {
		p.set(w, "reid_continue", "", -1)
		http.Redirect(w, r, "/admin/login", 303)
		return
	}
	accounts := p.savedAccounts(r, uuid.Nil, uuid.Nil, false, nil)
	if r.Method == "GET" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		accountChooser.Execute(w, map[string]any{"Accounts": accounts})
		return
	}
	a, ok := selectedAccount(accounts, r.PostFormValue("account"))
	if !ok {
		fail(w, 400, "account_unavailable")
		return
	}
	p.activateAccount(w, r, a.Token, int(time.Until(a.Expires).Seconds())+1)
	http.Redirect(w, r, "/admin/overview", 303)
}
