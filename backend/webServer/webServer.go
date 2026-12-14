package webServer

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect"
	connectcors "connectrpc.com/cors"
	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
	"github.com/gamimediaharvester/backend/gen/harvester/v1/harvesterv1connect"
	"github.com/gamimediaharvester/backend/webServer/handler"
	"github.com/rs/cors"
)

func corsMiddleware(allowedOrigins []string, next http.Handler) http.Handler {
	if len(allowedOrigins) == 0 {
		allowedOrigins = []string{"*"}
	}
	return cors.New(cors.Options{
		AllowedOrigins: allowedOrigins,
		AllowedMethods: connectcors.AllowedMethods(),
		AllowedHeaders: append(connectcors.AllowedHeaders(), "Authorization"),
		ExposedHeaders: append(connectcors.ExposedHeaders(), "Content-Disposition", "X-Cache-Hit", "X-Media-ID"),
		MaxAge:         7200,
	}).Handler(next)
}

// NewMux constructs the HTTP handler combining Connect RPC and /files/{id} binary streaming.
func NewMux(cfg config.Configuration, store *cache.Store, engine handler.Downloader) http.Handler {
	mux := http.NewServeMux()
	interceptors := connect.WithInterceptors(LoggingInterceptor(), AuthInterceptor(cfg.APIKey))
	rpcPath, rpcHandler := harvesterv1connect.NewHarvesterServiceHandler(
		handler.NewHarvesterHandler(cfg, store, engine),
		interceptors,
	)

	mux.Handle(rpcPath, corsMiddleware(cfg.AllowedOrigins, rpcHandler))
	mux.Handle("GET /files/{id}", corsMiddleware(cfg.AllowedOrigins, serveCachedFile(cfg.APIKey, store)))
	return mux
}

// Start creates and configures the HTTP/1.1 + HTTP/2 (h2c) server.
func Start(cfg config.Configuration, store *cache.Store, engine handler.Downloader) *http.Server {
	protocols := &http.Protocols{}
	protocols.SetHTTP1(true)
	protocols.SetHTTP2(true)
	protocols.SetUnencryptedHTTP2(true)

	server := &http.Server{
		Addr:              cfg.ServerAddr,
		Handler:           NewMux(cfg, store, engine),
		Protocols:         protocols,
		ReadHeaderTimeout: 15 * time.Second,
	}
	slog.Info("Web server listening", slog.String("addr", cfg.ServerAddr))
	return server
}

func serveCachedFile(apiKey string, store *cache.Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !validAPIKey(apiKey, r.Header.Get("Authorization"), r.URL.Query().Get("api_key")) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}

		entry, mediaPath, err := store.Get(r.Context(), r.PathValue("id"))
		if err != nil {
			if errors.Is(err, cache.ErrNotFound) {
				http.Error(w, "cached file not found", http.StatusNotFound)
				return
			}
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}

		safeName := strings.ReplaceAll(entry.Filename, `"`, "")
		w.Header().Set("Content-Type", entry.ContentType)
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, safeName))
		w.Header().Set("X-Cache-Hit", "true")
		w.Header().Set("X-Media-ID", entry.ID)
		http.ServeFile(w, r, mediaPath)
	})
}
