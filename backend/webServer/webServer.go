package webServer

import (
	"context"
	"crypto/subtle"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"connectrpc.com/connect"
	connectcors "connectrpc.com/cors"
	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
	"github.com/gamimediaharvester/backend/downloader"
	harvesterv1 "github.com/gamimediaharvester/backend/gen/harvester/v1"
	"github.com/gamimediaharvester/backend/gen/harvester/v1/harvesterv1connect"
	"github.com/rs/cors"
)

const Version = "0.2.1"

// Downloader abstracts the media download engine for testing.
type Downloader interface {
	Download(ctx context.Context, req downloader.Request) (*downloader.Result, error)
	ToolVersions(ctx context.Context) (ytDlpVer, ffmpegVer string)
}

type harvesterHandler struct {
	cfg    config.Configuration
	store  *cache.Store
	engine Downloader
}

func (h *harvesterHandler) Health(ctx context.Context, _ *connect.Request[harvesterv1.HealthRequest]) (*connect.Response[harvesterv1.HealthResponse], error) {
	ytVer, ffVer := h.engine.ToolVersions(ctx)
	count, _ := h.store.Count(ctx)
	return connect.NewResponse(&harvesterv1.HealthResponse{
		Status:             "ok",
		Version:            Version,
		YtDlpVersion:       ytVer,
		FfmpegVersion:      ffVer,
		CacheItems:         count,
		AuthRequired:       h.cfg.APIKey != "",
		CookiesConfigured:  h.cfg.CookiesConfigured(),
		SupportedPlatforms: []string{"twitter", "reddit", "instagram"},
	}), nil
}

func (h *harvesterHandler) DownloadMedia(ctx context.Context, req *connect.Request[harvesterv1.DownloadMediaRequest]) (*connect.Response[harvesterv1.DownloadMediaResponse], error) {
	dlCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	res, err := h.engine.Download(dlCtx, downloader.Request{
		URL:   req.Msg.GetUrl(),
		AsGIF: req.Msg.GetAsGif(),
		Site:  req.Msg.GetSite(),
	})
	if err != nil {
		return nil, rpcErr(err)
	}
	return connect.NewResponse(&harvesterv1.DownloadMediaResponse{Item: entryToProto(res.Entry, res.Cached)}), nil
}

func (h *harvesterHandler) ListCache(ctx context.Context, req *connect.Request[harvesterv1.ListCacheRequest]) (*connect.Response[harvesterv1.ListCacheResponse], error) {
	entries, err := h.store.List(ctx, int(req.Msg.GetLimit()))
	if err != nil {
		return nil, rpcErr(err)
	}
	items := make([]*harvesterv1.MediaItem, len(entries))
	for i, e := range entries {
		items[i] = entryToProto(e, true)
	}
	return connect.NewResponse(&harvesterv1.ListCacheResponse{Items: items}), nil
}

func (h *harvesterHandler) DeleteCacheItem(ctx context.Context, req *connect.Request[harvesterv1.DeleteCacheItemRequest]) (*connect.Response[harvesterv1.DeleteCacheItemResponse], error) {
	if err := h.store.Delete(ctx, req.Msg.GetId()); err != nil {
		return nil, rpcErr(err)
	}
	return connect.NewResponse(&harvesterv1.DeleteCacheItemResponse{}), nil
}

func (h *harvesterHandler) SyncCookies(_ context.Context, req *connect.Request[harvesterv1.SyncCookiesRequest]) (*connect.Response[harvesterv1.SyncCookiesResponse], error) {
	raw := strings.TrimSpace(req.Msg.GetNetscapeCookies())
	if raw == "" || len(raw) > 512*1024 {
		return nil, connect.NewError(connect.CodeInvalidArgument, errors.New("cookies payload must be non-empty and under 512KB"))
	}
	target := h.cfg.CookiesTargetPath()
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, []byte(raw+"\n"), 0o600); err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	var count int32
	for line := range strings.SplitSeq(raw, "\n") {
		if l := strings.TrimSpace(line); l != "" && !strings.HasPrefix(l, "#") {
			count++
		}
	}
	slog.Info("Synced browser cookies", "count", count, "path", target)
	return connect.NewResponse(&harvesterv1.SyncCookiesResponse{CookieCount: count}), nil
}

func rpcErr(err error) error {
	switch {
	case errors.Is(err, downloader.ErrInvalidURL), errors.Is(err, downloader.ErrUnsupportedSite):
		return connect.NewError(connect.CodeInvalidArgument, err)
	case errors.Is(err, cache.ErrNotFound):
		return connect.NewError(connect.CodeNotFound, err)
	default:
		return connect.NewError(connect.CodeInternal, err)
	}
}

func entryToProto(e cache.Entry, cached bool) *harvesterv1.MediaItem {
	return &harvesterv1.MediaItem{
		Id:          e.ID,
		Filename:    e.Filename,
		ContentType: e.ContentType,
		SizeBytes:   e.SizeBytes,
		Cached:      cached,
		AsGif:       e.AsGIF,
		Site:        e.Site,
		Title:       e.Title,
		SourceUrl:   e.SourceURL,
		DownloadUrl: "/files/" + e.ID,
		CreatedAt:   e.CreatedAt.UTC().Format(time.RFC3339),
	}
}

func validAPIKey(expected, authHeader, queryKey string) bool {
	if expected == "" {
		return true
	}
	token := strings.TrimSpace(queryKey)
	if raw, ok := strings.CutPrefix(authHeader, "Bearer "); ok {
		token = strings.TrimSpace(raw)
	}
	return subtle.ConstantTimeCompare([]byte(token), []byte(expected)) == 1
}

func authInterceptor(apiKey string) connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			if req.Spec().Procedure != harvesterv1connect.HarvesterServiceHealthProcedure &&
				!validAPIKey(apiKey, req.Header().Get("Authorization"), "") {
				return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("missing or invalid API key"))
			}
			return next(ctx, req)
		}
	}
}

func loggingInterceptor() connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			start := time.Now()
			resp, err := next(ctx, req)
			proc, dur := req.Spec().Procedure, time.Since(start)
			if err == nil {
				slog.Info("RPC completed", "procedure", proc, "duration", dur)
				return resp, nil
			}
			code := connect.CodeOf(err)
			level := slog.LevelWarn
			if code == connect.CodeInternal || code == connect.CodeUnknown || code == connect.CodeUnavailable {
				level = slog.LevelError
			}
			slog.Log(ctx, level, "RPC failed", "procedure", proc, "code", code, "duration", dur, "error", err)
			return resp, err
		}
	}
}

// NewMux constructs the HTTP handler combining Connect RPC and /files/{id} binary streaming.
func NewMux(cfg config.Configuration, store *cache.Store, engine Downloader) http.Handler {
	origins := cfg.AllowedOrigins
	if len(origins) == 0 {
		origins = []string{"*"}
	}
	withCORS := cors.New(cors.Options{
		AllowedOrigins: origins,
		AllowedMethods: connectcors.AllowedMethods(),
		AllowedHeaders: append(connectcors.AllowedHeaders(), "Authorization"),
		ExposedHeaders: append(connectcors.ExposedHeaders(), "Content-Disposition", "X-Cache-Hit", "X-Media-ID"),
		MaxAge:         7200,
	}).Handler

	mux := http.NewServeMux()
	rpcPath, rpcHandler := harvesterv1connect.NewHarvesterServiceHandler(
		&harvesterHandler{cfg: cfg, store: store, engine: engine},
		connect.WithInterceptors(loggingInterceptor(), authInterceptor(cfg.APIKey)),
	)
	mux.Handle(rpcPath, withCORS(rpcHandler))
	mux.Handle("GET /files/{id}", withCORS(serveCachedFile(cfg.APIKey, store)))
	return mux
}

// Start creates and configures the HTTP/1.1 + HTTP/2 (h2c) server.
func Start(cfg config.Configuration, store *cache.Store, engine Downloader) *http.Server {
	var protocols http.Protocols
	protocols.SetHTTP1(true)
	protocols.SetHTTP2(true)
	protocols.SetUnencryptedHTTP2(true)

	slog.Info("Web server listening", "addr", cfg.ServerAddr)
	return &http.Server{
		Addr:              cfg.ServerAddr,
		Handler:           NewMux(cfg, store, engine),
		Protocols:         &protocols,
		ReadHeaderTimeout: 15 * time.Second,
	}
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
			} else {
				http.Error(w, "internal error", http.StatusInternalServerError)
			}
			return
		}
		h := w.Header()
		h.Set("Content-Type", entry.ContentType)
		h.Set("Content-Disposition", `attachment; filename="`+strings.ReplaceAll(entry.Filename, `"`, "")+`"`)
		h.Set("X-Cache-Hit", "true")
		h.Set("X-Media-ID", entry.ID)
		http.ServeFile(w, r, mediaPath)
	})
}
