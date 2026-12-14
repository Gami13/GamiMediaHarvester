package webServer

import (
	"context"
	"crypto/subtle"
	"errors"
	"log/slog"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/gamimediaharvester/backend/gen/harvester/v1/harvesterv1connect"
)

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

// AuthInterceptor enforces Bearer token auth on mutating/private RPCs when apiKey is configured.
func AuthInterceptor(apiKey string) connect.UnaryInterceptorFunc {
	authRequired := map[string]bool{
		harvesterv1connect.HarvesterServiceDownloadMediaProcedure:   true,
		harvesterv1connect.HarvesterServiceListCacheProcedure:       true,
		harvesterv1connect.HarvesterServiceDeleteCacheItemProcedure: true,
	}

	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			if authRequired[req.Spec().Procedure] && !validAPIKey(apiKey, req.Header().Get("Authorization"), "") {
				return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("missing or invalid API key"))
			}
			return next(ctx, req)
		}
	}
}

// LoggingInterceptor logs every Connect RPC call with duration and status level.
func LoggingInterceptor() connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			start := time.Now()
			resp, err := next(ctx, req)
			duration := time.Since(start)
			if err == nil {
				slog.Info("RPC Request Completed", slog.String("procedure", req.Spec().Procedure), slog.Duration("duration", duration))
				return resp, nil
			}
			code := connect.CodeOf(err)
			attrs := []any{
				slog.String("procedure", req.Spec().Procedure),
				slog.String("code", code.String()),
				slog.Duration("duration", duration),
				slog.Any("error", err),
			}
			if code == connect.CodeInternal || code == connect.CodeUnknown || code == connect.CodeUnavailable {
				slog.Error("RPC Request Server Error", attrs...)
			} else {
				slog.Warn("RPC Request Client Warning", attrs...)
			}
			return resp, err
		}
	}
}
