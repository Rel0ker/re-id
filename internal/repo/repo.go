package repo

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrDuplicateSlug = errors.New("duplicate org slug")
var ErrNotFound = errors.New("not found")

type Repo struct {
	Pool *pgxpool.Pool
}

func (r *Repo) OrgBySlug(ctx context.Context, slug string) (id uuid.UUID, err error) {
	slug = strings.ToLower(strings.TrimSpace(slug))
	var raw string
	err = r.Pool.QueryRow(ctx,
		`SELECT id::text FROM organizations WHERE slug = $1`,
		slug,
	).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrNotFound
	}
	if err != nil {
		return uuid.Nil, err
	}
	return uuid.Parse(raw)
}

func (r *Repo) UserByOrgEmail(ctx context.Context, orgID uuid.UUID, email string) (userID uuid.UUID, emailVerified bool, err error) {
	email = strings.ToLower(strings.TrimSpace(email))
	var raw string
	err = r.Pool.QueryRow(ctx,
		`SELECT id::text, email_verified FROM users WHERE org_id = $1 AND email = $2`,
		orgID, email,
	).Scan(&raw, &emailVerified)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, ErrNotFound
	}
	if err != nil {
		return uuid.Nil, false, err
	}
	uid, err := uuid.Parse(raw)
	return uid, emailVerified, err
}

func (r *Repo) CreateOrgAndAdmin(ctx context.Context, orgName, slug, email, passwordHash string) (orgID, userID uuid.UUID, err error) {
	orgName = strings.TrimSpace(orgName)
	slug = strings.ToLower(strings.TrimSpace(slug))
	email = strings.ToLower(strings.TrimSpace(email))

	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var orgRaw string
	err = tx.QueryRow(ctx,
		`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id::text`,
		orgName, slug,
	).Scan(&orgRaw)
	if err != nil {
		if strings.Contains(err.Error(), "organizations_slug_key") || strings.Contains(err.Error(), "duplicate key") {
			return uuid.Nil, uuid.Nil, ErrDuplicateSlug
		}
		return uuid.Nil, uuid.Nil, err
	}
	orgID, err = uuid.Parse(orgRaw)
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}

	var userRaw string
	err = tx.QueryRow(ctx,
		`INSERT INTO users (org_id, email, email_verified, account_role, password_hash)
		 VALUES ($1, $2, false, 'admin', $3) RETURNING id::text`,
		orgID, email, strings.TrimSpace(passwordHash),
	).Scan(&userRaw)
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	userID, err = uuid.Parse(userRaw)
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	return orgID, userID, nil
}

func (r *Repo) UserByOrgEmailWithPassword(ctx context.Context, orgID uuid.UUID, email string) (userID uuid.UUID, passwordHash string, err error) {
	email = strings.ToLower(strings.TrimSpace(email))
	var raw string
	err = r.Pool.QueryRow(ctx,
		`SELECT id::text, COALESCE(password_hash, '') FROM users WHERE org_id = $1 AND email = $2`,
		orgID, email,
	).Scan(&raw, &passwordHash)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, "", ErrNotFound
	}
	if err != nil {
		return uuid.Nil, "", err
	}
	uid, err := uuid.Parse(raw)
	return uid, passwordHash, err
}

func (r *Repo) UsersByEmailWithPassword(ctx context.Context, email string) ([]PasswordAccount, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, email::text, COALESCE(password_hash, '')
		FROM users
		WHERE email = $1
		ORDER BY created_at ASC`, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []PasswordAccount
	for rows.Next() {
		var uid, mail, hash string
		if err := rows.Scan(&uid, &mail, &hash); err != nil {
			return nil, err
		}
		id, err := uuid.Parse(uid)
		if err != nil {
			return nil, err
		}
		out = append(out, PasswordAccount{
			UserID:       id,
			Email:        mail,
			PasswordHash: hash,
		})
	}
	return out, rows.Err()
}

func hashSessionToken(plain string) string {
	h := sha256.Sum256([]byte(plain))
	return hex.EncodeToString(h[:])
}

func (r *Repo) CreateSession(ctx context.Context, userID uuid.UUID, ttl time.Duration, method string) (plainToken string, err error) {
	raw := uuid.New().String() + uuid.New().String()
	plainToken = strings.ReplaceAll(raw, "-", "")
	if len(plainToken) > 64 {
		plainToken = plainToken[:64]
	}
	th := hashSessionToken(plainToken)
	exp := time.Now().Add(ttl)
	_, err = r.Pool.Exec(ctx,
		`INSERT INTO sessions (user_id, token_hash, expires_at, method) VALUES ($1, $2, $3, $4)`,
		userID, th, exp, method,
	)
	if err != nil {
		return "", err
	}
	return plainToken, nil
}

type SessionUser struct {
	UserID      uuid.UUID
	OrgID       uuid.UUID
	Email       string
	OrgSlug     string
	OrgName     string
	AccountRole string
}

// EmailMembership — аккаунт в организации для данного email (отдельная строка users).
type EmailMembership struct {
	UserID  uuid.UUID
	OrgID   uuid.UUID
	OrgSlug string
	OrgName string
}

// OrgMember — пользователь внутри организации.
type OrgMember struct {
	UserID        uuid.UUID
	Email         string
	EmailVerified bool
	AccountRole   string
	CreatedAt     time.Time
}

type PasswordAccount struct {
	UserID       uuid.UUID
	Email        string
	PasswordHash string
}

// Application — OAuth-приложение организации.
type Application struct {
	ID                     uuid.UUID
	OrgID                  uuid.UUID
	Name                   string
	ClientID               string
	RedirectURIs           []string
	PostLogoutRedirectURIs []string
	MaintenanceMode        bool
	MaintenanceHTML        string
	AdminsOnlyLogin        bool
	LoginMethods           map[string]any
	Theme                  map[string]any
	RiskPolicy             map[string]any
	CreatedAt              time.Time
	UpdatedAt              time.Time
}

func (r *Repo) SessionUser(ctx context.Context, plainToken string) (SessionUser, error) {
	var out SessionUser
	th := hashSessionToken(plainToken)
	var uid, oid, email, slug, oname, role string
	err := r.Pool.QueryRow(ctx, `
		SELECT u.id::text, u.org_id::text, u.email::text, o.slug, o.name, u.account_role::text
		FROM sessions s
		JOIN users u ON u.id = s.user_id
		JOIN organizations o ON o.id = u.org_id
		WHERE s.token_hash = $1 AND s.expires_at > now()
	`, th).Scan(&uid, &oid, &email, &slug, &oname, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, ErrNotFound
	}
	if err != nil {
		return out, err
	}
	out.UserID, _ = uuid.Parse(uid)
	out.OrgID, _ = uuid.Parse(oid)
	out.Email = email
	out.OrgSlug = slug
	out.OrgName = oname
	out.AccountRole = role
	return out, nil
}

func (r *Repo) RevokeSession(ctx context.Context, plainToken string) error {
	th := hashSessionToken(plainToken)
	ct, err := r.Pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, th)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repo) SetEmailVerified(ctx context.Context, userID uuid.UUID) error {
	_, err := r.Pool.Exec(ctx, `UPDATE users SET email_verified = true, updated_at = now() WHERE id = $1`, userID)
	return err
}

func hashClientSecret(plain string) string {
	h := sha256.Sum256([]byte(plain))
	return hex.EncodeToString(h[:])
}

func makeClientID() string {
	return "rid_" + strings.ReplaceAll(uuid.NewString(), "-", "")
}

func makeClientSecret() string {
	v := uuid.NewString() + uuid.NewString()
	return strings.ReplaceAll(v, "-", "")
}

func (r *Repo) ListApplicationsByOrg(ctx context.Context, orgID uuid.UUID) ([]Application, error) {
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, org_id::text, name, client_id, redirect_uris, post_logout_redirect_uris, maintenance_mode, maintenance_html, admins_only_login, login_methods, theme, risk_policy, created_at, updated_at
		FROM applications
		WHERE org_id = $1
		ORDER BY created_at ASC`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []Application
	for rows.Next() {
		var a Application
		var idRaw, orgRaw string
		if err := rows.Scan(
			&idRaw,
			&orgRaw,
			&a.Name,
			&a.ClientID,
			&a.RedirectURIs,
			&a.PostLogoutRedirectURIs,
			&a.MaintenanceMode,
			&a.MaintenanceHTML,
			&a.AdminsOnlyLogin,
			&a.LoginMethods,
			&a.Theme,
			&a.RiskPolicy,
			&a.CreatedAt,
			&a.UpdatedAt,
		); err != nil {
			return nil, err
		}
		aID, err := uuid.Parse(idRaw)
		if err != nil {
			return nil, err
		}
		oID, err := uuid.Parse(orgRaw)
		if err != nil {
			return nil, err
		}
		a.ID = aID
		a.OrgID = oID
		out = append(out, a)
	}
	return out, rows.Err()
}

func (r *Repo) CreateApplication(
	ctx context.Context,
	orgID uuid.UUID,
	name string,
	redirectURIs []string,
	postLogoutRedirectURIs []string,
	maintenanceMode bool,
	maintenanceHTML string,
	adminsOnlyLogin bool,
	loginMethods map[string]any,
	theme map[string]any,
	riskPolicy map[string]any,
) (Application, string, error) {
	name = strings.TrimSpace(name)
	clientID := makeClientID()
	clientSecret := makeClientSecret()
	secretHash := hashClientSecret(clientSecret)

	var out Application
	var idRaw, orgRaw string
	err := r.Pool.QueryRow(ctx, `
		INSERT INTO applications (
			org_id, name, client_id, client_secret_hash, redirect_uris, post_logout_redirect_uris,
			maintenance_mode, maintenance_html, admins_only_login, login_methods, theme, risk_policy
		)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		RETURNING id::text, org_id::text, name, client_id, redirect_uris, post_logout_redirect_uris, maintenance_mode, maintenance_html, admins_only_login, login_methods, theme, risk_policy, created_at, updated_at`,
		orgID,
		name,
		clientID,
		secretHash,
		redirectURIs,
		postLogoutRedirectURIs,
		maintenanceMode,
		maintenanceHTML,
		adminsOnlyLogin,
		loginMethods,
		theme,
		riskPolicy,
	).Scan(
		&idRaw,
		&orgRaw,
		&out.Name,
		&out.ClientID,
		&out.RedirectURIs,
		&out.PostLogoutRedirectURIs,
		&out.MaintenanceMode,
		&out.MaintenanceHTML,
		&out.AdminsOnlyLogin,
		&out.LoginMethods,
		&out.Theme,
		&out.RiskPolicy,
		&out.CreatedAt,
		&out.UpdatedAt,
	)
	if err != nil {
		return Application{}, "", err
	}
	aID, err := uuid.Parse(idRaw)
	if err != nil {
		return Application{}, "", err
	}
	oID, err := uuid.Parse(orgRaw)
	if err != nil {
		return Application{}, "", err
	}
	out.ID = aID
	out.OrgID = oID
	return out, clientSecret, nil
}

func (r *Repo) SetApplicationMaintenance(ctx context.Context, orgID, appID uuid.UUID, enabled bool, html string) error {
	ct, err := r.Pool.Exec(ctx, `
		UPDATE applications
		SET maintenance_mode = $1, maintenance_html = $2, updated_at = now()
		WHERE id = $3 AND org_id = $4`,
		enabled, html, appID, orgID,
	)
	if err != nil {
		return err
	}
	if ct.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repo) UpdateApplication(
	ctx context.Context,
	orgID, appID uuid.UUID,
	name string,
	redirectURIs []string,
	postLogoutRedirectURIs []string,
	maintenanceMode bool,
	maintenanceHTML string,
	adminsOnlyLogin bool,
	loginMethods map[string]any,
	theme map[string]any,
	riskPolicy map[string]any,
) (Application, error) {
	name = strings.TrimSpace(name)
	var out Application
	var idRaw, orgRaw string
	ct, err := r.Pool.Query(ctx, `
		UPDATE applications
		SET
			name = $1,
			redirect_uris = $2,
			post_logout_redirect_uris = $3,
			maintenance_mode = $4,
			maintenance_html = $5,
			admins_only_login = $6,
			login_methods = $7,
			theme = $8,
			risk_policy = $9,
			updated_at = now()
		WHERE id = $10 AND org_id = $11
		RETURNING id::text, org_id::text, name, client_id, redirect_uris, post_logout_redirect_uris, maintenance_mode, maintenance_html, admins_only_login, login_methods, theme, risk_policy, created_at, updated_at`,
		name,
		redirectURIs,
		postLogoutRedirectURIs,
		maintenanceMode,
		maintenanceHTML,
		adminsOnlyLogin,
		loginMethods,
		theme,
		riskPolicy,
		appID,
		orgID,
	)
	if err != nil {
		return Application{}, err
	}
	defer ct.Close()
	if !ct.Next() {
		if ct.Err() != nil {
			return Application{}, ct.Err()
		}
		return Application{}, ErrNotFound
	}
	if err := ct.Scan(
		&idRaw,
		&orgRaw,
		&out.Name,
		&out.ClientID,
		&out.RedirectURIs,
		&out.PostLogoutRedirectURIs,
		&out.MaintenanceMode,
		&out.MaintenanceHTML,
		&out.AdminsOnlyLogin,
		&out.LoginMethods,
		&out.Theme,
		&out.RiskPolicy,
		&out.CreatedAt,
		&out.UpdatedAt,
	); err != nil {
		return Application{}, err
	}
	aID, err := uuid.Parse(idRaw)
	if err != nil {
		return Application{}, err
	}
	oID, err := uuid.Parse(orgRaw)
	if err != nil {
		return Application{}, err
	}
	out.ID = aID
	out.OrgID = oID
	return out, nil
}

func (r *Repo) ListOrgMembers(ctx context.Context, orgID uuid.UUID) ([]OrgMember, error) {
	rows, err := r.Pool.Query(ctx, `
		SELECT id::text, email::text, email_verified, account_role::text, created_at
		FROM users
		WHERE org_id = $1
		ORDER BY created_at ASC`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []OrgMember
	for rows.Next() {
		var uid, email, role string
		var verified bool
		var createdAt time.Time
		if err := rows.Scan(&uid, &email, &verified, &role, &createdAt); err != nil {
			return nil, err
		}
		id, err := uuid.Parse(uid)
		if err != nil {
			return nil, err
		}
		out = append(out, OrgMember{
			UserID:        id,
			Email:         email,
			EmailVerified: verified,
			AccountRole:   role,
			CreatedAt:     createdAt.UTC(),
		})
	}
	return out, rows.Err()
}

func (r *Repo) MembershipsByEmail(ctx context.Context, email string) ([]EmailMembership, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	rows, err := r.Pool.Query(ctx, `
		SELECT u.id::text, u.org_id::text, o.slug, o.name
		FROM users u
		JOIN organizations o ON o.id = u.org_id
		WHERE u.email = $1
		ORDER BY o.name ASC`, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []EmailMembership
	for rows.Next() {
		var uid, oid, slug, name string
		if err := rows.Scan(&uid, &oid, &slug, &name); err != nil {
			return nil, err
		}
		puid, err := uuid.Parse(uid)
		if err != nil {
			return nil, err
		}
		poid, err := uuid.Parse(oid)
		if err != nil {
			return nil, err
		}
		out = append(out, EmailMembership{
			UserID:  puid,
			OrgID:   poid,
			OrgSlug: slug,
			OrgName: name,
		})
	}
	return out, rows.Err()
}
