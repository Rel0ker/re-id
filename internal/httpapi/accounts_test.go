package httpapi

import (
	"crypto/rand"
	"crypto/rsa"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"re-id/internal/config"
)

func TestAccountCookies(t *testing.T) {
	a, b, c := strings.Repeat("a", 64), strings.Repeat("b", 64), strings.Repeat("c", 64)
	r := httptest.NewRequest("GET", "https://id.example/oauth/accounts", nil)
	r.AddCookie(&http.Cookie{Name: "reid_session", Value: a})
	r.AddCookie(&http.Cookie{Name: accountCookie, Value: b + "." + a + ".invalid"})
	p := &provider{cfg: config.Config{PublicIssuerURL: "https://id.example"}}
	w := httptest.NewRecorder()
	p.activateAccount(w, r, c, 1234)
	for _, cookie := range w.Result().Cookies() {
		if !cookie.Secure || !cookie.HttpOnly || cookie.SameSite != http.SameSiteLaxMode {
			t.Fatal("insecure cookie")
		}
		switch cookie.Name {
		case "reid_session":
			if cookie.Value != c || cookie.MaxAge != 1234 {
				t.Fatal("active cookie")
			}
		case accountCookie:
			if cookie.Value != c+"."+a+"."+b || cookie.MaxAge != accountMaxAge {
				t.Fatal("saved accounts")
			}
		}
	}
	w = httptest.NewRecorder()
	p.forgetAccount(w, r)
	for _, cookie := range w.Result().Cookies() {
		if cookie.Name == accountCookie && cookie.Value != b {
			t.Fatal("logout removed other account")
		}
		if cookie.Name == "reid_session" && cookie.MaxAge >= 0 {
			t.Fatal("active session not cleared")
		}
	}
	if sessionTTL(config.Config{}) != 90*24*time.Hour {
		t.Fatal("TTL is not 90 days")
	}
}

func TestExplicitAccountSelection(t *testing.T) {
	a, b := savedAccount{SID: uuid.New()}, savedAccount{SID: uuid.New()}
	if got, ok := selectedAccount([]savedAccount{a, b}, b.SID.String()); !ok || got.SID != b.SID {
		t.Fatal("wrong session")
	}
	if _, ok := selectedAccount([]savedAccount{a, b}, uuid.NewString()); ok {
		t.Fatal("unknown session accepted")
	}
	if _, ok := selectedAccount([]savedAccount{a, b}, ""); ok {
		t.Fatal("implicit selection")
	}
}

func TestFolioIndex(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	p := &provider{key: key}
	w := httptest.NewRecorder()
	token := strings.Repeat("a", 64)
	p.saveFolioIndex(w, []string{token})
	c := w.Result().Cookies()[0]
	if c.Path != folioPath || !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteNoneMode || c.Value == "" {
		t.Fatal("invalid index")
	}
	r := httptest.NewRequest("POST", folioPath, nil)
	c.Value = "bad" + c.Value
	r.AddCookie(c)
	w = httptest.NewRecorder()
	p.folioAccounts(w, r)
	if w.Code != 403 {
		t.Fatal("missing widget headers")
	}
	r.Header.Set("Sec-Fetch-Site", "same-origin")
	r.Header.Set("X-Folio-Widget", "1")
	w = httptest.NewRecorder()
	p.folioAccounts(w, r)
	if strings.TrimSpace(w.Body.String()) != "[]" {
		t.Fatal("invalid index accepted")
	}
}
