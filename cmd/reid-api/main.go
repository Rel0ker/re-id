package main

import (
	"context"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/joho/godotenv"

	"re-id/internal/config"
	"re-id/internal/db"
	httpx "re-id/internal/httpapi"
	"re-id/internal/repo"
)

// loadEnv: .env в cwd; если запуск из каталога web/, сначала подхватываем ../.env (корень монорепо).
func loadEnv() {
	wd, err := os.Getwd()
	if err != nil {
		_ = godotenv.Load()
		return
	}
	if filepath.Base(wd) == "web" {
		parent := filepath.Join(wd, "..", ".env")
		if _, err := os.Stat(parent); err == nil {
			_ = godotenv.Load(parent)
		}
	}
	local := filepath.Join(wd, ".env")
	if _, err := os.Stat(local); err == nil {
		_ = godotenv.Load(local)
	}
}

func main() {
	loadEnv()

	cfg := config.Load()

	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(log)

	slog.Info(
		"captcha_keys",
		"server_key_set", cfg.SmartCaptchaServerKey != "",
		"client_key_set", cfg.SmartCaptchaClientKey != "",
	)

	ctxDB, cancelDB := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancelDB()

	pool, err := db.Connect(ctxDB, cfg.PostgresURL)
	if err != nil {
		log.Error("postgres_connect", "err", err.Error())
		os.Exit(1)
	}
	defer pool.Close()

	wd, err := os.Getwd()
	if err != nil {
		log.Error("getwd", "err", err.Error())
		os.Exit(1)
	}
	migrationsDir := filepath.Join(wd, "migrations")
	for _, d := range []string{
		filepath.Join(wd, "migrations"),
		filepath.Join(wd, "..", "migrations"),
		filepath.Join(wd, "..", "..", "migrations"),
	} {
		if st, err := os.Stat(d); err == nil && st.IsDir() {
			migrationsDir = d
			break
		}
	}
	if err := db.ApplyMigrations(context.Background(), pool, migrationsDir); err != nil {
		log.Error("migrations", "err", err.Error(), "dir", migrationsDir)
		os.Exit(1)
	}

	rp := &repo.Repo{Pool: pool}

	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Recoverer)
	r.Use(middleware.Timeout(60 * time.Second))
	r.Use(httpx.AllowedHost(cfg))

	httpx.Mount(r, cfg, rp)

	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      90 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Info("http_listen", "addr", cfg.HTTPAddr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Error("listen", "err", err.Error())
			os.Exit(1)
		}
	}()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	<-ctx.Done()

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Error("shutdown", "err", err.Error())
	}
}
