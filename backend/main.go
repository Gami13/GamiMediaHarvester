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
	"syscall"
	"time"

	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
	"github.com/gamimediaharvester/backend/downloader"
	"github.com/gamimediaharvester/backend/utils"
	"github.com/gamimediaharvester/backend/webServer"
	"github.com/gamimediaharvester/backend/webServer/handler"
	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var ddl string

func must[T any](v T, err error) T {
	if err != nil {
		slog.Error("Startup failed", slog.Any("error", err))
		panic(err)
	}
	return v
}

func main() {
	config.Load()
	cfg := config.Config
	if err := utils.InitializeLogging(cfg.LogsDir, cfg.LogLevel); err != nil {
		panic("failed to initialize logger: " + err.Error())
	}

	db := must(sql.Open(config.DatabaseDriver, cfg.DatabaseSource))
	defer db.Close()
	must(db.Exec(ddl))
	_, _ = db.Exec(`ALTER TABLE media_cache ADD COLUMN last_accessed_at TEXT NOT NULL DEFAULT ''`)
	store := must(cache.New(cfg.CacheDir, db))

	engine := downloader.New(cfg, store)
	ytVer, ffVer := engine.ToolVersions(context.Background())
	slog.Info("GamiMediaHarvester ready",
		slog.String("version", handler.Version),
		slog.String("addr", cfg.ServerAddr),
		slog.String("data_dir", cfg.DataDir),
		slog.String("yt_dlp", ytVer),
		slog.String("ffmpeg", ffVer),
		slog.Bool("api_key_set", cfg.APIKey != ""),
		slog.Bool("cookies_configured", cfg.CookiesConfigured()),
	)
	if !cfg.CookiesConfigured() {
		slog.Warn("No yt-dlp cookies configured; set COOKIES_FROM_BROWSER or COOKIES_FILE for Instagram/login-gated media")
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	if cfg.CacheMaxBytes() > 0 || cfg.CacheTTL() > 0 {
		prune := func() {
			if n, err := store.Prune(ctx, cfg.CacheMaxBytes(), cfg.CacheTTL()); err != nil {
				slog.Warn("Cache prune failed", slog.Any("error", err))
			} else if n > 0 {
				slog.Info("Pruned expired/LRU cache entries", slog.Int("evicted", n))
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
			slog.Error("Web server failed", slog.Any("error", err))
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	slog.Info("Shutting down gracefully")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
}
