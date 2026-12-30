package httpapi

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"re-id/internal/config"
)

func TestMirrorBoundaries(t *testing.T) {
	cfg := config.Config{PublicIssuerURL: config.CanonicalIssuerURL}
	cfg.Mail.PublicWebURL = config.CanonicalIssuerURL
	req := httptest.NewRequest("POST", onlineOrigin+"/oauth/authorize", nil)
	req.Header.Set("Origin", onlineOrigin)
	if validBrowserOrigin(cfg, req) {
		t.Fatal("mirror must be opt-in")
	}
	cfg.OnlineMirror = true
	if !validBrowserOrigin(cfg, req) {
		t.Fatal("same-origin mirror request rejected")
	}
	for _, origin := range []string{"", "null", "https://id-re.online.example", "https://id-re.ru"} {
		req.Header.Set("Origin", origin)
		if validBrowserOrigin(cfg, req) {
			t.Fatalf("accepted cross-origin request %q", origin)
		}
	}
	req.Header.Set("Origin", onlineOrigin)
	req.Host = "id-re.ru"
	if validBrowserOrigin(cfg, req) {
		t.Fatal("mirror origin accepted on canonical endpoint")
	}
	req.Header.Set("X-ReID-Web-Host", "id-re.online")
	if emailBase(cfg, req) != config.CanonicalIssuerURL {
		t.Fatal("public forwarded header changed email target")
	}
	req.Host = "reid-api:8080"
	if emailBase(cfg, req) != onlineOrigin {
		t.Fatal("email should continue on the initiating host")
	}
	req.Header.Set("X-ReID-Web-Host", "id-re.online.evil")
	if emailBase(cfg, req) != config.CanonicalIssuerURL {
		t.Fatal("arbitrary email target")
	}
}

func TestMirrorDiscoveryAndPasskeys(t *testing.T) {
	cfg := config.Config{PublicIssuerURL: config.CanonicalIssuerURL, OnlineMirror: true}
	req := httptest.NewRequest("GET", onlineOrigin+"/.well-known/openid-configuration", nil)
	rec := httptest.NewRecorder()
	discovery(cfg)(rec, req)
	var doc map[string]any
	if json.Unmarshal(rec.Body.Bytes(), &doc) != nil || doc["issuer"] != config.CanonicalIssuerURL ||
		doc["authorization_endpoint"] != onlineOrigin+"/oauth/authorize" ||
		doc["token_endpoint"] != config.CanonicalIssuerURL+"/oauth/token" {
		t.Fatal("incorrect discovery metadata")
	}
	req = httptest.NewRequest("GET", config.CanonicalIssuerURL+"/.well-known/webauthn", nil)
	rec = httptest.NewRecorder()
	relatedOrigins(cfg)(rec, req)
	var related struct{ Origins []string }
	if json.Unmarshal(rec.Body.Bytes(), &related) != nil || len(related.Origins) != 1 || related.Origins[0] != onlineOrigin {
		t.Fatal("unexpected related origins")
	}
	cfg.OnlineMirror = false
	rec = httptest.NewRecorder()
	relatedOrigins(cfg)(rec, req)
	if rec.Code != 404 {
		t.Fatal("disabled mirror must not be trusted")
	}
}
