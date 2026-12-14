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

// AuthInterceptor enforces Bearer token auth on mutating/private RPCs when apiKey is configured.
func AuthInterceptor(apiKey string) connect.UnaryInterceptorFunc {
	authRequired := map[string]bool{
		harvesterv1connect.HarvesterServiceDownloadMediaProcedure:   true,
		harvesterv1connect.HarvesterServiceListCacheProcedure:       true,
		harvesterv1connect.HarvesterServiceDeleteCacheItemProcedure: true,
	}

	return connect.UnaryInterceptorFunc(func(next connect.UnaryFunc) connect.UnaryFunc {
		return connect.UnaryFunc(func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			if apiKey == "" || !authRequired[req.Spec().Procedure] {
				return next(ctx, req)
			}

			authHeader := req.Header().Get("Authorization")
			if authHeader == "" {
				return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("missing authorization header"))
			}

			const prefix = "Bearer "
			if !strings.HasPrefix(authHeader, prefix) {
				return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("invalid authorization header format"))
			}

			token := strings.TrimSpace(strings.TrimPrefix(authHeader, prefix))
			if subtle.ConstantTimeCompare([]byte(token), []byte(apiKey)) != 1 {
				return nil, connect.NewError(connect.CodeUnauthenticated, errors.New("invalid API key"))
			}

			return next(ctx, req)
		})
	})
}

// LoggingInterceptor logs every Connect RPC call with duration and status level.
func LoggingInterceptor() connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			start := time.Now()
			resp, err := next(ctx, req)
			duration := time.Since(start)
			if err != nil {
				code := connect.CodeOf(err)
				switch code {
				case connect.CodeInvalidArgument,
					connect.CodeNotFound,
					connect.CodeUnauthenticated,
					connect.CodePermissionDenied,
					connect.CodeAlreadyExists,
					connect.CodeFailedPrecondition,
					connect.CodeCanceled:
					slog.Warn("RPC Request Client Warning",
						slog.String("procedure", req.Spec().Procedure),
						slog.String("code", code.String()),
						slog.Duration("duration", duration),
						slog.Any("error", err),
					)
				default:
					slog.Error("RPC Request Server Error",
						slog.String("procedure", req.Spec().Procedure),
						slog.String("code", code.String()),
						slog.Duration("duration", duration),
						slog.Any("error", err),
					)
				}
			} else {
				slog.Info("RPC Request Completed",
					slog.String("procedure", req.Spec().Procedure),
					slog.Duration("duration", duration),
				)
			}
			return resp, err
		}
	}
}
