package orgslug

import (
	"fmt"
	"regexp"
	"strings"
	"unicode"
)

var slugRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$`)

// Valid проверяет формат slug для БД (3–63 символа, латиница и дефис).
func Valid(s string) bool {
	s = strings.TrimSpace(strings.ToLower(s))
	if len(s) < 3 || len(s) > 63 {
		return false
	}
	return slugRe.MatchString(s)
}

var ruLatin = map[rune]string{
	'а': "a", 'б': "b", 'в': "v", 'г': "g", 'д': "d", 'е': "e", 'ё': "e",
	'ж': "zh", 'з': "z", 'и': "i", 'й': "y", 'к': "k", 'л': "l", 'м': "m",
	'н': "n", 'о': "o", 'п': "p", 'р': "r", 'с': "s", 'т': "t", 'у': "u",
	'ф': "f", 'х': "h", 'ц': "ts", 'ч': "ch", 'ш': "sh", 'щ': "sch",
	'ъ': "", 'ы': "y", 'ь': "", 'э': "e", 'ю': "yu", 'я': "ya",
}

// BaseFromName строит основу slug из названия организации (латиница + транслитерация кириллицы).
func BaseFromName(name string) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(name) {
		r = unicode.ToLower(r)
		switch {
		case r >= 'a' && r <= 'z' || r >= '0' && r <= '9':
			b.WriteRune(r)
		case r == ' ' || r == '-' || r == '_' || r == '.' || r == ',':
			b.WriteByte('-')
		default:
			if tr, ok := ruLatin[r]; ok {
				b.WriteString(tr)
			}
		}
	}
	s := strings.Trim(b.String(), "-")
	for strings.Contains(s, "--") {
		s = strings.ReplaceAll(s, "--", "-")
	}
	if s == "" {
		s = "org"
	}
	return s
}

// WithDigitSuffix обрезает основу под лимит 63 символа и добавляет -NNNN (NNNN от 0 до 9999).
func WithDigitSuffix(base string, n uint16) string {
	suf := fmt.Sprintf("-%04d", n%10000)
	maxBaseLen := 63 - len(suf)
	if maxBaseLen < 1 {
		maxBaseLen = 1
	}
	b := strings.TrimRight(strings.TrimSpace(strings.ToLower(base)), "-")
	if len(b) > maxBaseLen {
		b = b[:maxBaseLen]
		b = strings.TrimRight(b, "-")
	}
	if b == "" {
		b = "org"
	}
	out := b + suf
	if len(out) > 63 {
		return out[:63]
	}
	return out
}
