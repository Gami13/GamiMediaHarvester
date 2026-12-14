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
	DatabaseDriver    = "sqlite"
	databaseFilename  = "database.db"
	databaseArguments = "mode=rwc&_busy_timeout=5000&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(1)"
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
	GifFPS             int        `env:"GIF_FPS" envDefault:"15"`
	GifMaxWidth        int        `env:"GIF_MAX_WIDTH" envDefault:"720"`
	CacheMaxMB         int        `env:"CACHE_MAX_MB" envDefault:"1024"`
	CacheTTLHours      int        `env:"CACHE_TTL_HOURS" envDefault:"168"`
	AllowAnyDomain     bool       `env:"ALLOW_ANY_DOMAIN" envDefault:"false"`

	StateDir       string
	LogsDir        string
	CacheDir       string
	DatabaseSource string
}

// CookiesConfigured reports whether yt-dlp cookie auth is enabled.
func (c Configuration) CookiesConfigured() bool {
	return c.CookiesFile != "" || c.CookiesFromBrowser != ""
}

// CacheMaxBytes returns the configured disk cache budget in bytes (0 disables size eviction).
func (c Configuration) CacheMaxBytes() int64 {
	if c.CacheMaxMB <= 0 {
		return 0
	}
	return int64(c.CacheMaxMB) * 1024 * 1024
}

// CacheTTL returns the cache entry expiration duration (0 disables TTL eviction).
func (c Configuration) CacheTTL() time.Duration {
	if c.CacheTTLHours <= 0 {
		return 0
	}
	return time.Duration(c.CacheTTLHours) * time.Hour
}

// Config is populated by Load and treated as read-only afterward.
var Config Configuration

// Load reads, validates, stores configuration, and creates runtime directories.
func Load() {
	cfg, err := ParseEnvironment(env.ToMap(os.Environ()))
	if err != nil {
		panic(fmt.Sprintf("load configuration: %v", err))
	}
	for _, dir := range []string{cfg.StateDir, cfg.LogsDir, cfg.CacheDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			panic(fmt.Sprintf("create runtime directory %q: %v", dir, err))
		}
	}
	Config = cfg
}

// ParseEnvironment parses configuration from an environment map.
func ParseEnvironment(environment map[string]string) (Configuration, error) {
	if dataDir, isSet := environment["DATA_DIR"]; isSet && strings.TrimSpace(dataDir) == "" {
		return Configuration{}, fmt.Errorf("DATA_DIR must not be empty")
	}
	cfg, err := env.ParseAsWithOptions[Configuration](env.Options{Environment: environment})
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
	cfg.DatabaseSource = fmt.Sprintf("file:%s?%s", filepath.ToSlash(filepath.Join(cfg.StateDir, databaseFilename)), databaseArguments)
	cfg.CookiesFromBrowser = strings.TrimSpace(cfg.CookiesFromBrowser)
	cfg.CookiesFile = strings.TrimSpace(cfg.CookiesFile)
	cfg.APIKey = strings.TrimSpace(cfg.APIKey)
	return cfg, nil
}
