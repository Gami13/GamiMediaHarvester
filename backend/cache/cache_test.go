package cache

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

func TestPruneTTLAndLRU(t *testing.T) {
	tmp := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(tmp, "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	schema, err := os.ReadFile(filepath.Join("..", "schema.sql"))
	if err != nil {
		t.Fatalf("read schema: %v", err)
	}
	if _, err := db.Exec(string(schema)); err != nil {
		t.Fatalf("exec schema: %v", err)
	}

	store, err := New(filepath.Join(tmp, "cache"), db)
	if err != nil {
		t.Fatalf("cache.New: %v", err)
	}

	ctx := context.Background()
	now := time.Now().UTC()

	add := func(url string, size int, created time.Time) string {
		id := Key(url, false)
		file := id + ".mp4"
		if err := os.WriteFile(filepath.Join(store.Dir(), file), make([]byte, size), 0o644); err != nil {
			t.Fatalf("write file: %v", err)
		}
		if err := store.Put(ctx, Entry{
			ID: id, NormalizedURL: url, SourceURL: url, Site: "twitter",
			Filename: file, StoredFile: file, ContentType: "video/mp4",
			SizeBytes: int64(size), CreatedAt: created,
		}); err != nil {
			t.Fatalf("put: %v", err)
		}
		return id
	}

	expiredID := add("https://x.com/a/status/1", 100, now.Add(-48*time.Hour))
	oldID := add("https://x.com/a/status/2", 100, now.Add(-2*time.Hour))
	newID := add("https://x.com/a/status/3", 100, now.Add(-1*time.Hour))

	// Touch oldID so newID becomes the least-recently-accessed non-expired item.
	if _, _, err := store.Get(ctx, oldID); err != nil {
		t.Fatalf("get oldID: %v", err)
	}

	evicted, err := store.Prune(ctx, 150, 24*time.Hour)
	if err != nil {
		t.Fatalf("Prune: %v", err)
	}
	if evicted != 2 {
		t.Fatalf("evicted = %d, want 2 (expired + LRU)", evicted)
	}
	if _, _, err := store.Get(ctx, expiredID); err != ErrNotFound {
		t.Fatalf("expected expiredID to be evicted")
	}
	if _, _, err := store.Get(ctx, newID); err != ErrNotFound {
		t.Fatalf("expected newID (LRU) to be evicted")
	}
	if _, _, err := store.Get(ctx, oldID); err != nil {
		t.Fatalf("expected recently-accessed oldID to remain, got %v", err)
	}
}
