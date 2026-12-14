package cache

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

var ErrNotFound = errors.New("cache entry not found")

const entryCols = `id, normalized_url, source_url, site, title, filename, stored_file, content_type, size_bytes, as_gif, created_at`

// Entry represents a cached media item indexed in SQLite and stored on disk.
type Entry struct {
	ID            string
	NormalizedURL string
	SourceURL     string
	Site          string
	Title         string
	Filename      string
	StoredFile    string
	ContentType   string
	SizeBytes     int64
	AsGIF         bool
	CreatedAt     time.Time
}

// Store manages disk media files + SQLite metadata index with per-key locking.
type Store struct {
	dir   string
	db    *sql.DB
	locks sync.Map
}

// New creates a Store backed by dir (media files) and db (SQLite index).
func New(dir string, db *sql.DB) (*Store, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create cache dir: %w", err)
	}
	return &Store{dir: dir, db: db}, nil
}

// Dir returns the cache directory holding media files.
func (s *Store) Dir() string { return s.dir }

// Key computes a deterministic cache ID for a normalized URL and format mode.
func Key(normalizedURL string, asGIF bool) string {
	mode := "video"
	if asGIF {
		mode = "gif"
	}
	sum := sha256.Sum256([]byte(mode + "|" + normalizedURL))
	return hex.EncodeToString(sum[:16])
}

// LockKey acquires an exclusive lock for a specific cache key and returns an unlock function.
func (s *Store) LockKey(id string) func() {
	v, _ := s.locks.LoadOrStore(id, &sync.Mutex{})
	mu := v.(*sync.Mutex)
	mu.Lock()
	return mu.Unlock
}

// Get retrieves a cached entry if both its SQLite row and media file exist on disk.
func (s *Store) Get(ctx context.Context, id string) (*Entry, string, error) {
	if !isValidID(id) {
		return nil, "", ErrNotFound
	}
	entry, err := scanEntry(s.db.QueryRowContext(ctx, `SELECT `+entryCols+` FROM media_cache WHERE id = ?`, id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, "", ErrNotFound
		}
		return nil, "", fmt.Errorf("query cache entry: %w", err)
	}

	mediaPath := filepath.Join(s.dir, filepath.Base(entry.StoredFile))
	info, err := os.Stat(mediaPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			_, _ = s.db.ExecContext(ctx, `DELETE FROM media_cache WHERE id = ?`, id)
			return nil, "", ErrNotFound
		}
		return nil, "", fmt.Errorf("stat cached media: %w", err)
	}
	entry.SizeBytes = info.Size()
	return &entry, mediaPath, nil
}

// Put inserts or updates a media cache record in SQLite.
func (s *Store) Put(ctx context.Context, e Entry) error {
	if !isValidID(e.ID) {
		return fmt.Errorf("invalid cache id %q", e.ID)
	}
	if e.CreatedAt.IsZero() {
		e.CreatedAt = time.Now().UTC()
	}
	asGifInt := 0
	if e.AsGIF {
		asGifInt = 1
	}

	_, err := s.db.ExecContext(ctx, `
		INSERT INTO media_cache (`+entryCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			title = excluded.title, filename = excluded.filename, stored_file = excluded.stored_file,
			content_type = excluded.content_type, size_bytes = excluded.size_bytes,
			as_gif = excluded.as_gif, created_at = excluded.created_at
	`, e.ID, e.NormalizedURL, e.SourceURL, e.Site, e.Title, e.Filename, e.StoredFile, e.ContentType, e.SizeBytes, asGifInt, e.CreatedAt.UTC().Format(time.RFC3339))
	if err != nil {
		return fmt.Errorf("upsert cache entry: %w", err)
	}
	return nil
}

// Delete removes both the media file on disk and the SQLite metadata row.
func (s *Store) Delete(ctx context.Context, id string) error {
	entry, mediaPath, err := s.Get(ctx, id)
	if err != nil {
		return err
	}
	_ = os.Remove(mediaPath)
	_, err = s.db.ExecContext(ctx, `DELETE FROM media_cache WHERE id = ?`, entry.ID)
	return err
}

// List returns cached entries ordered newest-first.
func (s *Store) List(ctx context.Context, limit int) ([]Entry, error) {
	if limit <= 0 || limit > 200 {
		limit = 30
	}
	rows, err := s.db.QueryContext(ctx, `SELECT `+entryCols+` FROM media_cache ORDER BY created_at DESC LIMIT ?`, limit)
	if err != nil {
		return nil, fmt.Errorf("list cache entries: %w", err)
	}
	defer rows.Close()

	entries := make([]Entry, 0)
	for rows.Next() {
		entry, err := scanEntry(rows)
		if err != nil {
			continue
		}
		if _, err := os.Stat(filepath.Join(s.dir, filepath.Base(entry.StoredFile))); err == nil {
			entries = append(entries, entry)
		}
	}
	return entries, rows.Err()
}

// Count returns the total number of indexed cache entries.
func (s *Store) Count(ctx context.Context) (int64, error) {
	var count int64
	return count, s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM media_cache`).Scan(&count)
}

func scanEntry(row interface{ Scan(...any) error }) (Entry, error) {
	var e Entry
	var asGifInt int
	var createdStr string
	err := row.Scan(
		&e.ID, &e.NormalizedURL, &e.SourceURL, &e.Site, &e.Title,
		&e.Filename, &e.StoredFile, &e.ContentType, &e.SizeBytes, &asGifInt, &createdStr,
	)
	if err != nil {
		return Entry{}, err
	}
	e.AsGIF = asGifInt != 0
	if ts, err := time.Parse(time.RFC3339, createdStr); err == nil {
		e.CreatedAt = ts
	}
	return e, nil
}

func isValidID(id string) bool {
	if len(id) != 32 {
		return false
	}
	_, err := hex.DecodeString(id)
	return err == nil
}
