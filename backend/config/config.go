package config

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/caarlos0/env/v11"
)

const (
	DatabaseDriver = "sqlite"
	dbArgs         = "mode=rwc&_busy_timeout=5000&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(1)"
)

// Configuration contains parsed settings and runtime paths derived from DATA_DIR.
type Configuration struct {
	DataDir            string     `env:"DATA_DIR" envDefault:"./data"`
	ServerAddr         string     `env:"SERVER_ADDR" envDefault:"127.0.0.1:8080"`
	LogLevel           slog.Level `env:"LOG_LEVEL" envDefault:"INFO"`
	APIKey             string     `env:"API_KEY"`
	AllowedOrigins     []string   `env:"ALLOWED_ORIGINS" envSeparator:"," envDefault:"*"`
	YtDlpPath          string     `env:"YTDLP_PATH" envDefault:"yt-dlp"`
	FFmpegPath         string     `env:"FFMPEG_PATH" envDefault:"ffmpeg"`
	CookiesFromBrowser string     `env:"COOKIES_FROM_BROWSER"`
	CookiesFile        string     `env:"COOKIES_FILE"`
	ProxyURL           string     `env:"PROXY_URL"`
	GifFPS             int        `env:"GIF_FPS" envDefault:"15"`
	GifMaxWidth        int        `env:"GIF_MAX_WIDTH" envDefault:"720"`
	CacheMaxMB         int        `env:"CACHE_MAX_MB" envDefault:"1024"`
	CacheTTLHours      int        `env:"CACHE_TTL_HOURS" envDefault:"168"`
	AllowAnyDomain     bool       `env:"ALLOW_ANY_DOMAIN" envDefault:"false"`

	StateDir, LogsDir, CacheDir, DatabaseSource string
}

func (c Configuration) CookiesTargetPath() string {
	if c.CookiesFile != "" {
		return c.CookiesFile
	}
	return filepath.Join(c.StateDir, "cookies.txt")
}

func (c Configuration) ActiveCookiesFile() string {
	if c.CookiesFile != "" {
		return c.CookiesFile
	}
	if c.StateDir != "" {
		p := filepath.Join(c.StateDir, "cookies.txt")
		if info, err := os.Stat(p); err == nil && info.Size() > 0 {
			return p
		}
	}
	return ""
}

func (c Configuration) CookiesConfigured() bool {
	return c.ActiveCookiesFile() != "" || c.CookiesFromBrowser != ""
}

func (c Configuration) CacheMaxBytes() int64 {
	return max(0, int64(c.CacheMaxMB)) * 1024 * 1024
}

func (c Configuration) CacheTTL() time.Duration {
	return max(0, time.Duration(c.CacheTTLHours)) * time.Hour
}

// Load parses environment variables, validates settings, and creates runtime directories.
func Load() (Configuration, error) {
	if v, ok := os.LookupEnv("DATA_DIR"); ok && strings.TrimSpace(v) == "" {
		return Configuration{}, fmt.Errorf("DATA_DIR must not be empty")
	}
	cfg, err := env.ParseAs[Configuration]()
	if err != nil {
		return Configuration{}, fmt.Errorf("parse environment: %w", err)
	}
	if cfg.GifFPS <= 0 || cfg.GifMaxWidth <= 0 {
		return Configuration{}, fmt.Errorf("GIF_FPS and GIF_MAX_WIDTH must be greater than zero")
	}
	dataDir, err := filepath.Abs(filepath.Clean(cfg.DataDir))
	if err != nil {
		return Configuration{}, fmt.Errorf("resolve DATA_DIR: %w", err)
	}

	cfg.DataDir = dataDir
	cfg.StateDir = filepath.Join(dataDir, "state")
	cfg.LogsDir = filepath.Join(dataDir, "logs")
	cfg.CacheDir = filepath.Join(dataDir, "cache")
	cfg.DatabaseSource = fmt.Sprintf("file:%s?%s", filepath.ToSlash(filepath.Join(cfg.StateDir, "database.db")), dbArgs)
	cfg.CookiesFromBrowser = strings.TrimSpace(cfg.CookiesFromBrowser)
	cfg.CookiesFile = strings.TrimSpace(cfg.CookiesFile)
	cfg.ProxyURL = strings.TrimSpace(cfg.ProxyURL)
	cfg.APIKey = strings.TrimSpace(cfg.APIKey)

	for _, dir := range []string{cfg.StateDir, cfg.LogsDir, cfg.CacheDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return Configuration{}, fmt.Errorf("create runtime dir %q: %w", dir, err)
		}
	}
	return cfg, nil
}
