package config

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"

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
	AllowAnyDomain     bool       `env:"ALLOW_ANY_DOMAIN" envDefault:"false"`

	// Derived paths
	StateDir       string
	LogsDir        string
	CacheDir       string
	DatabaseSource string
}

// Config is populated by Load and treated as read-only afterward.
var Config Configuration

// Load reads, validates, stores the process configuration, and prepares its
// mutable directories. It panics when startup configuration is invalid.
func Load() {
	cfg, err := ParseEnvironment(env.ToMap(os.Environ()))
	if err != nil {
		panic(fmt.Sprintf("load configuration: %v", err))
	}
	if err := PrepareFilesystem(cfg); err != nil {
		panic(fmt.Sprintf("prepare runtime directories: %v", err))
	}
	Config = cfg
}

// ParseEnvironment parses configuration from an environment map (also used in tests).
func ParseEnvironment(environment map[string]string) (Configuration, error) {
	if dataDir, isSet := environment["DATA_DIR"]; isSet && strings.TrimSpace(dataDir) == "" {
		return Configuration{}, fmt.Errorf("DATA_DIR must not be empty")
	}

	cfg, err := env.ParseAsWithOptions[Configuration](env.Options{Environment: environment})
	if err != nil {
		return Configuration{}, fmt.Errorf("parse environment: %w", err)
	}

	if cfg.GifFPS <= 0 {
		return Configuration{}, fmt.Errorf("GIF_FPS must be greater than zero")
	}
	if cfg.GifMaxWidth <= 0 {
		return Configuration{}, fmt.Errorf("GIF_MAX_WIDTH must be greater than zero")
	}

	dataDir, err := filepath.Abs(filepath.Clean(cfg.DataDir))
	if err != nil {
		return Configuration{}, fmt.Errorf("resolve DATA_DIR: %w", err)
	}

	cfg.DataDir = dataDir
	cfg.StateDir = filepath.Join(cfg.DataDir, "state")
	cfg.LogsDir = filepath.Join(cfg.DataDir, "logs")
	cfg.CacheDir = filepath.Join(cfg.DataDir, "cache")
	databasePath := filepath.Join(cfg.StateDir, databaseFilename)
	cfg.DatabaseSource = fmt.Sprintf("file:%s?%s", filepath.ToSlash(databasePath), databaseArguments)
	cfg.CookiesFromBrowser = strings.TrimSpace(cfg.CookiesFromBrowser)
	cfg.CookiesFile = strings.TrimSpace(cfg.CookiesFile)
	cfg.APIKey = strings.TrimSpace(cfg.APIKey)

	return cfg, nil
}

// PrepareFilesystem creates mutable runtime directories under DATA_DIR.
func PrepareFilesystem(cfg Configuration) error {
	for _, directory := range []string{
		cfg.StateDir,
		cfg.LogsDir,
		cfg.CacheDir,
	} {
		if err := os.MkdirAll(directory, 0o755); err != nil {
			return fmt.Errorf("create runtime directory %q: %w", directory, err)
		}
	}
	return nil
}
