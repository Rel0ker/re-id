package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

type service struct{ name, method, auth, token, issuer, profile string }

var services = map[string]service{
	"google":   {"Google", "oauth_google", "https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token", "https://accounts.google.com", ""},
	"telegram": {"Telegram", "telegram_bot", "https://oauth.telegram.org/auth", "https://oauth.telegram.org/token", "https://oauth.telegram.org", ""},
	"vk":       {"VK ID", "oauth_vk", "https://id.vk.com/authorize", "https://id.vk.com/oauth2/auth", "", "https://id.vk.com/oauth2/user_info"},
	"yandex":   {"Яндекс ID", "oauth_yandex", "https://oauth.yandex.ru/authorize", "https://oauth.yandex.ru/token", "", "https://login.yandex.ru/info?format=json"},
}

func (p *provider) client(name string) (oauth2.Config, bool) {
	s, ok := services[name]
	if !ok {
		return oauth2.Config{}, false
	}
	prefix := "REID_" + strings.ToUpper(name)
	c := oauth2.Config{ClientID: os.Getenv(prefix + "_ID"), ClientSecret: os.Getenv(prefix + "_SECRET"), RedirectURL: p.cfg.PublicIssuerURL + "/oauth/external/" + name + "/callback", Endpoint: oauth2.Endpoint{AuthURL: s.auth, TokenURL: s.token, AuthStyle: oauth2.AuthStyleInParams}}
	if s.issuer != "" {
		c.Scopes = []string{"openid", "profile"}
	}
	if name == "telegram" {
		c.Endpoint.AuthStyle = oauth2.AuthStyleInHeader
	}
	return c, c.ClientID != "" && (name == "vk" || c.ClientSecret != "")
}
func (p *provider) providers(w http.ResponseWriter, r *http.Request) {
	var out []map[string]string
	for name, s := range services {
		if _, ok := p.client(name); ok {
			out = append(out, map[string]string{"id": name, "name": s.name, "method": s.method})
		}
	}
	writeJSON(w, 200, out)
}
func (p *provider) external(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "name")
	cfg, ok := p.client(name)
	if !ok {
		fail(w, 404, "disabled")
		return
	}
	s := services[name]
	ctx := r.Context()
	if r.Method == "POST" {
		a := action{Kind: "external", Method: name, Secret: []byte(oauth2.GenerateVerifier())}
		if r.PostFormValue("link") == "yes" {
			su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
			if e != nil {
				fail(w, 401, "login_required")
				return
			}
			a.User = su.UserID
			if r.PostFormValue("remove") == "yes" {
				if _, e = p.Pool.Exec(ctx, `DELETE FROM external_identities WHERE user_id=$1 AND provider=$2`, a.User, name); e != nil {
					fail(w, 500, "unavailable")
					return
				}
				http.Redirect(w, r, "/admin/overview", 303)
				return
			}
		}
		state, e := remember(p.Repo, r, a)
		if e != nil {
			fail(w, 503, "unavailable")
			return
		}
		p.set(w, "reid_external", state, 300)
		http.Redirect(w, r, cfg.AuthCodeURL(state, oauth2.S256ChallengeOption(string(a.Secret))), 303)
		return
	}
	if r.URL.Query().Get("state") == "" || r.URL.Query().Get("state") != cookie(r, "reid_external") {
		fail(w, 400, "invalid_state")
		return
	}
	a, ok := p.take(r, "external")
	if !ok || a.Method != name {
		fail(w, 403, "expired")
		return
	}
	p.set(w, "reid_external", "", -1)
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	opts := []oauth2.AuthCodeOption{oauth2.VerifierOption(string(a.Secret))}
	if name == "vk" {
		opts = append(opts, oauth2.SetAuthURLParam("device_id", r.URL.Query().Get("device_id")), oauth2.SetAuthURLParam("state", r.URL.Query().Get("state")))
	}
	token, e := cfg.Exchange(ctx, r.URL.Query().Get("code"), opts...)
	if e != nil {
		fail(w, 400, "provider_error")
		return
	}
	sub, e := s.subject(ctx, cfg, token)
	if e != nil || sub == "" {
		fail(w, 403, "invalid_profile")
		return
	}
	if a.User != uuid.Nil {
		su, e := p.SessionUser(ctx, cookie(r, "reid_session"))
		if e != nil || su.UserID != a.User {
			fail(w, 403, "session_changed")
			return
		}
		_, e = p.Pool.Exec(ctx, `INSERT INTO external_identities(user_id,provider,provider_sub) VALUES($1,$2,$3)`, su.UserID, name, sub)
		if e != nil {
			fail(w, 409, "already_linked")
			return
		}
		http.Redirect(w, r, "/admin/overview", 303)
		return
	}
	var uid uuid.UUID
	if p.Pool.QueryRow(ctx, `SELECT user_id FROM external_identities e JOIN users u ON u.id=e.user_id WHERE e.provider=$1 AND e.provider_sub=$2 AND u.email_verified`, name, sub).Scan(&uid) != nil {
		http.Error(w, "Сначала войдите по почте и привяжите этот способ входа в настройках ReID.", 403)
		return
	}
	ticket, e := needOTP(p.Repo, r, uid, s.method)
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	if ticket != "" {
		p.set(w, "reid_otp", ticket, 300)
		http.Redirect(w, r, "/second-factor", 303)
		return
	}
	ttl := sessionTTL(p.cfg)
	session, e := p.CreateSession(ctx, uid, ttl, s.method)
	if e != nil {
		fail(w, 503, "unavailable")
		return
	}
	p.set(w, "reid_session", session, int(ttl.Seconds()))
	p.set(w, "reid_otp", "", -1)
	http.Redirect(w, r, "/resume", 303)
}
func (s service) subject(ctx context.Context, c oauth2.Config, t *oauth2.Token) (string, error) {
	if s.issuer != "" {
		source, e := oidc.NewProvider(ctx, s.issuer)
		if e != nil {
			return "", e
		}
		raw, _ := t.Extra("id_token").(string)
		id, e := source.Verifier(&oidc.Config{ClientID: c.ClientID}).Verify(ctx, raw)
		if e != nil {
			return "", e
		}
		return id.Subject, nil
	}
	var res *http.Response
	var err error
	if s.method == "oauth_vk" {
		data := url.Values{"client_id": {c.ClientID}, "access_token": {t.AccessToken}}
		req, _ := http.NewRequestWithContext(ctx, "POST", s.profile, strings.NewReader(data.Encode()))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		res, err = http.DefaultClient.Do(req)
	} else {
		req, _ := http.NewRequestWithContext(ctx, "GET", s.profile, nil)
		req.Header.Set("Authorization", "OAuth "+t.AccessToken)
		res, err = http.DefaultClient.Do(req)
	}
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	var profile struct {
		ID   string `json:"id"`
		User struct {
			ID json.Number `json:"user_id"`
		} `json:"user"`
	}
	if res.StatusCode != 200 || json.NewDecoder(res.Body).Decode(&profile) != nil {
		return "", errors.New("invalid profile")
	}
	if s.method == "oauth_vk" {
		return profile.User.ID.String(), nil
	}
	return profile.ID, nil
}
