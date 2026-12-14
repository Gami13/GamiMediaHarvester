package webServer

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
	"github.com/gamimediaharvester/backend/downloader"
	harvesterv1 "github.com/gamimediaharvester/backend/gen/harvester/v1"
	"github.com/gamimediaharvester/backend/gen/harvester/v1/harvesterv1connect"
	_ "modernc.org/sqlite"
)

type fakeDownloader struct {
	store *cache.Store
}

func (f *fakeDownloader) Download(ctx context.Context, req downloader.Request) (*downloader.Result, error) {
	norm, site, err := downloader.NormalizeAndValidate(req.URL, false)
	if err != nil {
		return nil, err
	}
	id := cache.Key(norm, req.AsGIF)
	if entry, mediaPath, err := f.store.Get(ctx, id); err == nil {
		return &downloader.Result{Entry: *entry, MediaPath: mediaPath, Cached: true}, nil
	}

	ext := "mp4"
	ct := "video/mp4"
	payload := []byte("fake-mp4-bytes")
	if req.AsGIF {
		ext = "gif"
		ct = "image/gif"
		payload = []byte("GIF89a-fake-gif")
	}

	storedName := id + "." + ext
	mediaPath := filepath.Join(f.store.Dir(), storedName)
	if err := os.WriteFile(mediaPath, payload, 0o644); err != nil {
		return nil, err
	}

	entry := cache.Entry{
		ID:            id,
		NormalizedURL: norm,
		SourceURL:     req.URL,
		Site:          site,
		Filename:      site + "_sample." + ext,
		StoredFile:    storedName,
		ContentType:   ct,
		SizeBytes:     int64(len(payload)),
		AsGIF:         req.AsGIF,
		CreatedAt:     time.Now().UTC(),
	}
	if err := f.store.Put(ctx, entry); err != nil {
		return nil, err
	}
	return &downloader.Result{Entry: entry, MediaPath: mediaPath, Cached: false}, nil
}

func (f *fakeDownloader) ToolVersions(_ context.Context) (string, string) {
	return "2026.08.19", "ffmpeg test"
}

func TestConnectRPCAndFileStreaming(t *testing.T) {
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test.db")
	db, err := sql.Open(config.DatabaseDriver, dbPath)
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	defer db.Close()

	schema, err := os.ReadFile(filepath.Join("..", "schema.sql"))
	if err != nil {
		t.Fatalf("read schema.sql: %v", err)
	}
	if _, err := db.Exec(string(schema)); err != nil {
		t.Fatalf("exec schema: %v", err)
	}

	store, err := cache.New(filepath.Join(tmpDir, "cache"), db)
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}

	cfg := config.Configuration{
		APIKey:         "secret-key",
		AllowedOrigins: []string{"*"},
	}

	ts := httptest.NewServer(NewMux(cfg, store, &fakeDownloader{store: store}))
	defer ts.Close()

	client := harvesterv1connect.NewHarvesterServiceClient(http.DefaultClient, ts.URL)

	// 1. Health works without auth.
	healthResp, err := client.Health(context.Background(), connect.NewRequest(&harvesterv1.HealthRequest{}))
	if err != nil {
		t.Fatalf("Health: %v", err)
	}
	if healthResp.Msg.GetStatus() != "ok" || !healthResp.Msg.GetAuthRequired() {
		t.Fatalf("unexpected health response: %+v", healthResp.Msg)
	}

	// 2. DownloadMedia without auth returns Unauthenticated.
	_, err = client.DownloadMedia(context.Background(), connect.NewRequest(&harvesterv1.DownloadMediaRequest{
		Url:   "https://x.com/user/status/42",
		AsGif: true,
	}))
	if connect.CodeOf(err) != connect.CodeUnauthenticated {
		t.Fatalf("expected Unauthenticated, got %v", err)
	}

	// 3. DownloadMedia with Bearer token succeeds (miss then cache hit).
	dlReq := connect.NewRequest(&harvesterv1.DownloadMediaRequest{
		Url:   "https://x.com/user/status/42",
		AsGif: true,
	})
	dlReq.Header().Set("Authorization", "Bearer secret-key")
	dlResp, err := client.DownloadMedia(context.Background(), dlReq)
	if err != nil {
		t.Fatalf("DownloadMedia: %v", err)
	}
	item := dlResp.Msg.GetItem()
	if item.GetCached() || !item.GetAsGif() || item.GetContentType() != "image/gif" {
		t.Fatalf("unexpected media item: %+v", item)
	}

	// 4. Repeat request with tracking params hits cache.
	dlReq2 := connect.NewRequest(&harvesterv1.DownloadMediaRequest{
		Url:   "https://twitter.com/user/status/42?s=20",
		AsGif: true,
	})
	dlReq2.Header().Set("Authorization", "Bearer secret-key")
	dlResp2, err := client.DownloadMedia(context.Background(), dlReq2)
	if err != nil {
		t.Fatalf("DownloadMedia repeat: %v", err)
	}
	if !dlResp2.Msg.GetItem().GetCached() || dlResp2.Msg.GetItem().GetId() != item.GetId() {
		t.Fatalf("expected cache hit with same id, got %+v", dlResp2.Msg.GetItem())
	}

	// 5. GET /files/{id}?api_key=... streams cached GIF.
	fileResp, err := http.Get(ts.URL + item.GetDownloadUrl() + "?api_key=secret-key")
	if err != nil {
		t.Fatalf("GET file: %v", err)
	}
	defer fileResp.Body.Close()
	if fileResp.StatusCode != http.StatusOK || fileResp.Header.Get("Content-Type") != "image/gif" {
		t.Fatalf("unexpected file response: status=%d ct=%q", fileResp.StatusCode, fileResp.Header.Get("Content-Type"))
	}
}
