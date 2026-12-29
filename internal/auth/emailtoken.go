package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

type emailClaims struct {
	Client string `json:"client,omitempty"`
	Flow   string `json:"flow,omitempty"`
	E      string `json:"e"`
	O      string `json:"o"` // UUID организации; пусто — вход по email без привязки (несколько организаций)
	Exp    int64  `json:"exp"`
	N      string `json:"n"`
}

var (
	ErrInvalidToken = errors.New("invalid email token")
	ErrExpiredToken = errors.New("email token expired")
)

// SignEmailLoginToken подписывает одноразовый вход по ссылке. orgID может быть пустым, если у email несколько организаций.
func SignEmailLoginToken(secret []byte, email, orgID string, ttl time.Duration) (string, error) {
	return SignAppEmailLoginToken(secret, email, orgID, "", "", ttl)
}

// SignAppEmailLoginToken binds the email link to the original browser flow by its digest.
func SignAppEmailLoginToken(secret []byte, email, orgID, client, flow string, ttl time.Duration) (string, error) {
	if len(secret) < 16 {
		return "", fmt.Errorf("AUTH_EMAIL_SECRET слишком короткий")
	}
	email = strings.TrimSpace(strings.ToLower(email))
	if email == "" || len(email) > 320 {
		return "", fmt.Errorf("некорректный email")
	}
	orgID = strings.TrimSpace(orgID)
	if orgID != "" {
		if _, err := uuid.Parse(orgID); err != nil {
			return "", fmt.Errorf("некорректный org id")
		}
	}

	var nonce [10]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return "", err
	}

	cl := emailClaims{
		Client: client, Flow: flow,
		E:   email,
		O:   orgID,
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

// VerifyEmailLoginToken проверяет подпись и срок действия; возвращает email и UUID организации из токена.
func VerifyEmailLoginToken(secret []byte, token string) (email, orgID string, err error) {
	c, err := VerifyAppEmailLoginToken(secret, token)
	return c.E, c.O, err
}

// VerifyAppEmailLoginToken returns the claims only after signature and expiry checks.
func VerifyAppEmailLoginToken(secret []byte, token string) (emailClaims, error) {
	if len(secret) < 16 {
		return emailClaims{}, ErrInvalidToken
	}
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return emailClaims{}, ErrInvalidToken
	}
	payload, err := base64.RawURLEncoding.Strict().DecodeString(parts[0])
	if err != nil {
		return emailClaims{}, ErrInvalidToken
	}
	sig, err := base64.RawURLEncoding.Strict().DecodeString(parts[1])
	if err != nil {
		return emailClaims{}, ErrInvalidToken
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	if base64.RawURLEncoding.EncodeToString(payload) != parts[0] || base64.RawURLEncoding.EncodeToString(sig) != parts[1] || !hmac.Equal(sig, mac.Sum(nil)) {
		return emailClaims{}, ErrInvalidToken
	}

	var cl emailClaims
	if err := json.Unmarshal(payload, &cl); err != nil {
		return emailClaims{}, ErrInvalidToken
	}
	if time.Now().Unix() > cl.Exp {
		return emailClaims{}, ErrExpiredToken
	}
	cl.O = strings.TrimSpace(cl.O)
	if cl.O != "" {
		if _, err := uuid.Parse(cl.O); err != nil {
			return emailClaims{}, ErrInvalidToken
		}
	}
	cl.E = strings.TrimSpace(strings.ToLower(cl.E))
	return cl, nil
}
