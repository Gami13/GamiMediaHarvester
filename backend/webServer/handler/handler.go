package handler

import (
	"context"
	"errors"
	"fmt"
	"time"

	"connectrpc.com/connect"
	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
	"github.com/gamimediaharvester/backend/downloader"
	harvesterv1 "github.com/gamimediaharvester/backend/gen/harvester/v1"
)

const Version = "0.1.0"

// Downloader abstracts the media download engine for easy testing.
type Downloader interface {
	Download(ctx context.Context, req downloader.Request) (*downloader.Result, error)
	ToolVersions(ctx context.Context) (ytDlpVer string, ffmpegVer string)
}

// HarvesterHandler implements harvesterv1connect.HarvesterServiceHandler.
type HarvesterHandler struct {
	cfg    config.Configuration
	store  *cache.Store
	engine Downloader
}

// NewHarvesterHandler creates a new Connect RPC service handler.
func NewHarvesterHandler(cfg config.Configuration, store *cache.Store, engine Downloader) *HarvesterHandler {
	return &HarvesterHandler{
		cfg:    cfg,
		store:  store,
		engine: engine,
	}
}

func (h *HarvesterHandler) Health(
	ctx context.Context,
	_ *connect.Request[harvesterv1.HealthRequest],
) (*connect.Response[harvesterv1.HealthResponse], error) {
	ytVer, ffVer := h.engine.ToolVersions(ctx)
	count, _ := h.store.Count(ctx)

	return connect.NewResponse(&harvesterv1.HealthResponse{
		Status:             "ok",
		Version:            Version,
		YtDlpVersion:       ytVer,
		FfmpegVersion:      ffVer,
		CacheItems:         count,
		AuthRequired:       h.cfg.APIKey != "",
		CookiesConfigured:  h.cfg.CookiesFile != "" || h.cfg.CookiesFromBrowser != "",
		SupportedPlatforms: []string{"twitter", "reddit", "instagram"},
	}), nil
}

func (h *HarvesterHandler) DownloadMedia(
	ctx context.Context,
	req *connect.Request[harvesterv1.DownloadMediaRequest],
) (*connect.Response[harvesterv1.DownloadMediaResponse], error) {
	dlCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	res, err := h.engine.Download(dlCtx, downloader.Request{
		URL:   req.Msg.GetUrl(),
		AsGIF: req.Msg.GetAsGif(),
		Site:  req.Msg.GetSite(),
	})
	if err != nil {
		switch {
		case errors.Is(err, downloader.ErrInvalidURL), errors.Is(err, downloader.ErrUnsupportedSite):
			return nil, connect.NewError(connect.CodeInvalidArgument, err)
		default:
			return nil, connect.NewError(connect.CodeInternal, err)
		}
	}

	return connect.NewResponse(&harvesterv1.DownloadMediaResponse{
		Item: entryToProto(res.Entry, res.Cached),
	}), nil
}

func (h *HarvesterHandler) ListCache(
	ctx context.Context,
	req *connect.Request[harvesterv1.ListCacheRequest],
) (*connect.Response[harvesterv1.ListCacheResponse], error) {
	entries, err := h.store.List(ctx, int(req.Msg.GetLimit()))
	if err != nil {
		return nil, connect.NewError(connect.CodeInternal, err)
	}

	items := make([]*harvesterv1.MediaItem, 0, len(entries))
	for _, e := range entries {
		items = append(items, entryToProto(e, true))
	}

	return connect.NewResponse(&harvesterv1.ListCacheResponse{
		Items: items,
	}), nil
}

func (h *HarvesterHandler) DeleteCacheItem(
	ctx context.Context,
	req *connect.Request[harvesterv1.DeleteCacheItemRequest],
) (*connect.Response[harvesterv1.DeleteCacheItemResponse], error) {
	if err := h.store.Delete(ctx, req.Msg.GetId()); err != nil {
		if errors.Is(err, cache.ErrNotFound) {
			return nil, connect.NewError(connect.CodeNotFound, err)
		}
		return nil, connect.NewError(connect.CodeInternal, err)
	}
	return connect.NewResponse(&harvesterv1.DeleteCacheItemResponse{}), nil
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
		DownloadUrl: fmt.Sprintf("/files/%s", e.ID),
		CreatedAt:   e.CreatedAt.UTC().Format(time.RFC3339),
	}
}
