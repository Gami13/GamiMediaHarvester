package webServer

import (
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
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
	harvesterHandler := handler.NewHarvesterHandler(cfg, store, engine)

	mux := http.NewServeMux()
	interceptors := connect.WithInterceptors(LoggingInterceptor(), AuthInterceptor(cfg.APIKey))
	rpcPath, rpcHandler := harvesterv1connect.NewHarvesterServiceHandler(harvesterHandler, interceptors)

	mux.Handle(rpcPath, corsMiddleware(cfg.AllowedOrigins, rpcHandler))
	mux.Handle("GET /files/{id}", corsMiddleware(cfg.AllowedOrigins, serveCachedFile(cfg.APIKey, store)))

	return mux
}

// Start runs the HTTP server until the returned error or shutdown.
func Start(cfg config.Configuration, store *cache.Store, engine handler.Downloader) *http.Server {
	server := &http.Server{
		Addr:              cfg.ServerAddr,
		Handler:           NewMux(cfg, store, engine),
		ReadHeaderTimeout: 15 * time.Second,
	}
	slog.Info("Web server listening", slog.String("addr", cfg.ServerAddr))
	return server
}

func serveCachedFile(apiKey string, store *cache.Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if apiKey != "" {
			provided := ""
			if auth := r.Header.Get("Authorization"); strings.HasPrefix(auth, "Bearer ") {
				provided = strings.TrimSpace(strings.TrimPrefix(auth, "Bearer "))
			}
			if provided == "" {
				provided = strings.TrimSpace(r.URL.Query().Get("api_key"))
			}
			if subtle.ConstantTimeCompare([]byte(provided), []byte(apiKey)) != 1 {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
		}

		id := r.PathValue("id")
		entry, mediaPath, err := store.Get(r.Context(), id)
		if err != nil {
			if errors.Is(err, cache.ErrNotFound) {
				http.Error(w, "cached file not found", http.StatusNotFound)
				return
			}
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}

		f, err := os.Open(mediaPath)
		if err != nil {
			http.Error(w, "failed to open cached media", http.StatusInternalServerError)
			return
		}
		defer f.Close()

		info, err := f.Stat()
		if err != nil {
			http.Error(w, "failed to stat cached media", http.StatusInternalServerError)
			return
		}

		safeFilename := strings.ReplaceAll(entry.Filename, `"`, "")
		w.Header().Set("Content-Type", entry.ContentType)
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, safeFilename))
		w.Header().Set("X-Cache-Hit", "true")
		w.Header().Set("X-Media-ID", entry.ID)
		http.ServeContent(w, r, safeFilename, info.ModTime(), f)
	})
}
