package main

import (
	"context"
	"database/sql"
	_ "embed"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
	"github.com/gamimediaharvester/backend/downloader"
	"github.com/gamimediaharvester/backend/webServer"
	"github.com/lmittmann/tint"
	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var ddl string

func must[T any](v T, err error) T {
	if err != nil {
		slog.Error("Startup failed", "error", err)
		panic(err)
	}
	return v
}

func main() {
	cfg := must(config.Load())

	logPath := filepath.Join(cfg.LogsDir, "app_"+time.Now().Format("2006-01-02_15-04-05")+".log")
	logFile := must(os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o666))
	defer logFile.Close()
	slog.SetDefault(slog.New(slog.NewMultiHandler(
		tint.NewTextHandler(os.Stdout, &tint.Options{Level: cfg.LogLevel, TimeFormat: time.Stamp}),
		tint.NewTextHandler(logFile, &tint.Options{Level: cfg.LogLevel, TimeFormat: time.Stamp, NoColor: true}),
	)))
	slog.Info("Logger initialized", "log_file", logPath, "log_level", cfg.LogLevel)

	db := must(sql.Open(config.DatabaseDriver, cfg.DatabaseSource))
	defer db.Close()
	must(db.Exec(ddl))
	_, _ = db.Exec(`ALTER TABLE media_cache ADD COLUMN last_accessed_at TEXT NOT NULL DEFAULT ''`)
	store := must(cache.New(cfg.CacheDir, db))

	engine := downloader.New(cfg, store)
	ytVer, ffVer := engine.ToolVersions(context.Background())
	slog.Info("GamiMediaHarvester ready",
		"version", webServer.Version,
		"addr", cfg.ServerAddr,
		"data_dir", cfg.DataDir,
		"yt_dlp", ytVer,
		"ffmpeg", ffVer,
		"api_key_set", cfg.APIKey != "",
		"cookies_configured", cfg.CookiesConfigured(),
	)
	if !cfg.CookiesConfigured() {
		slog.Warn("No yt-dlp cookies configured; set COOKIES_FROM_BROWSER or COOKIES_FILE for Instagram/login-gated media")
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if maxBytes, ttl := cfg.CacheMaxBytes(), cfg.CacheTTL(); maxBytes > 0 || ttl > 0 {
		prune := func() {
			if n, err := store.Prune(ctx, maxBytes, ttl); err != nil {
				slog.Warn("Cache prune failed", "error", err)
			} else if n > 0 {
				slog.Info("Pruned expired/LRU cache entries", "evicted", n)
			}
		}
		prune()
		go func() {
			ticker := time.NewTicker(30 * time.Minute)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-ticker.C:
					prune()
				}
			}
		}()
	}

	srv := webServer.Start(cfg, store, engine)
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("Web server failed", "error", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	slog.Info("Shutting down gracefully")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
