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

func initializeApp() (*sql.DB, *cache.Store) {
	config.Load()

	if err := utils.InitializeLogging(config.Config.LogsDir, config.Config.LogLevel); err != nil {
		panic("failed to initialize logger: " + err.Error())
	}

	slog.Info("Configuration loaded",
		slog.String("data_dir", config.Config.DataDir),
		slog.String("server_addr", config.Config.ServerAddr),
		slog.Bool("api_key_set", config.Config.APIKey != ""),
		slog.Bool("cookies_configured", config.Config.CookiesFile != "" || config.Config.CookiesFromBrowser != ""),
	)

	database, err := sql.Open(config.DatabaseDriver, config.Config.DatabaseSource)
	if err != nil {
		slog.Error("Failed to open SQLite database", slog.Any("error", err))
		panic(err)
	}

	if _, err := database.Exec(ddl); err != nil {
		slog.Error("Failed to execute schema DDL", slog.Any("error", err))
		panic(err)
	}

	store, err := cache.New(config.Config.CacheDir, database)
	if err != nil {
		slog.Error("Failed to initialize cache store", slog.Any("error", err))
		panic(err)
	}

	slog.Info("Database and cache store initialized")
	return database, store
}

func main() {
	database, store := initializeApp()
	defer database.Close()

	engine := downloader.New(config.Config, store)
	ytVer, ffVer := engine.ToolVersions(context.Background())
	slog.Info("Media tools detected",
		slog.String("version", handler.Version),
		slog.String("yt_dlp", ytVer),
		slog.String("ffmpeg", ffVer),
	)

	if config.Config.CookiesFile == "" && config.Config.CookiesFromBrowser == "" {
		slog.Warn("No yt-dlp cookies configured; set COOKIES_FROM_BROWSER or COOKIES_FILE for Instagram/login-gated media")
	}

	srv := webServer.Start(config.Config, store, engine)

	errCh := make(chan error, 1)
	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case sig := <-sigCh:
		slog.Info("Shutting down gracefully", slog.String("signal", sig.String()))
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	case err := <-errCh:
		if err != nil {
			slog.Error("Web server failed", slog.Any("error", err))
			os.Exit(1)
		}
	}
}
