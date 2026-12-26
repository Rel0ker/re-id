package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

type orgPickClaims struct {
	T   string `json:"t"` // "org_pick"
	E   string `json:"e"`
	Exp int64  `json:"exp"`
	N   string `json:"n"`
}

// SignOrgChoiceToken — короткоживущий токен после magic-link, когда у email несколько организаций.
func SignOrgChoiceToken(secret []byte, email string, ttl time.Duration) (string, error) {
	if len(secret) < 16 {
		return "", fmt.Errorf("AUTH_EMAIL_SECRET слишком короткий")
	}
	email = strings.TrimSpace(strings.ToLower(email))
	if email == "" || len(email) > 320 {
		return "", fmt.Errorf("некорректный email")
	}
	var nonce [10]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return "", err
	}
	cl := orgPickClaims{
		T:   "org_pick",
		E:   email,
		Exp: time.Now().Add(ttl).Unix(),
		N:   hex.EncodeToString(nonce[:]),
	}
	payload, err := json.Marshal(cl)
	if err != nil {
		return "", err
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	sig := mac.Sum(nil)
	pEnc := base64.RawURLEncoding.EncodeToString(payload)
	sEnc := base64.RawURLEncoding.EncodeToString(sig)
	return pEnc + "." + sEnc, nil
}

// VerifyOrgChoiceToken проверяет токен выбора организации.
func VerifyOrgChoiceToken(secret []byte, token string) (email string, err error) {
	if len(secret) < 16 {
		return "", ErrInvalidToken
	}
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return "", ErrInvalidToken
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", ErrInvalidToken
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", ErrInvalidToken
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	if !hmac.Equal(sig, mac.Sum(nil)) {
		return "", ErrInvalidToken
	}
	var cl orgPickClaims
	if err := json.Unmarshal(payload, &cl); err != nil {
		return "", ErrInvalidToken
	}
	if cl.T != "org_pick" {
		return "", ErrInvalidToken
	}
	if time.Now().Unix() > cl.Exp {
		return "", ErrExpiredToken
	}
	return strings.TrimSpace(strings.ToLower(cl.E)), nil
}
