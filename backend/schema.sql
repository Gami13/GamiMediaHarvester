CREATE TABLE IF NOT EXISTS media_cache (
    id             TEXT PRIMARY KEY,
    normalized_url TEXT NOT NULL,
    source_url     TEXT NOT NULL,
    site           TEXT NOT NULL,
    title          TEXT NOT NULL DEFAULT '',
    filename       TEXT NOT NULL,
    stored_file    TEXT NOT NULL,
    content_type   TEXT NOT NULL,
    size_bytes     INTEGER NOT NULL,
    as_gif         INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_cache_created_at ON media_cache(created_at DESC);
