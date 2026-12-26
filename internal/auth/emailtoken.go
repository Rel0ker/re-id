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
	E   string `json:"e"`
	O   string `json:"o"` // UUID организации; пусто — вход по email без привязки (несколько организаций)
	Exp int64  `json:"exp"`
	N   string `json:"n"`
}

var (
	ErrInvalidToken = errors.New("invalid email token")
	ErrExpiredToken = errors.New("email token expired")
)

// SignEmailLoginToken подписывает одноразовый вход по ссылке. orgID может быть пустым, если у email несколько организаций.
func SignEmailLoginToken(secret []byte, email, orgID string, ttl time.Duration) (string, error) {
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
	if len(secret) < 16 {
		return "", "", ErrInvalidToken
	}
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return "", "", ErrInvalidToken
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", "", ErrInvalidToken
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", "", ErrInvalidToken
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write(payload)
	if !hmac.Equal(sig, mac.Sum(nil)) {
		return "", "", ErrInvalidToken
	}

	var cl emailClaims
	if err := json.Unmarshal(payload, &cl); err != nil {
		return "", "", ErrInvalidToken
	}
	if time.Now().Unix() > cl.Exp {
		return "", "", ErrExpiredToken
	}
	cl.O = strings.TrimSpace(cl.O)
	if cl.O != "" {
		if _, err := uuid.Parse(cl.O); err != nil {
			return "", "", ErrInvalidToken
		}
	}
	return strings.TrimSpace(strings.ToLower(cl.E)), cl.O, nil
}
