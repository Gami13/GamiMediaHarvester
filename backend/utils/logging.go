package utils

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/lmittmann/tint"
)

// InitializeLogging sets up dual console (colored tint) and file logging via slog.
func InitializeLogging(logDir string, level slog.Level) error {
	logFilePath := filepath.Join(logDir, fmt.Sprintf("app_%s.log", time.Now().Format("2006-01-02_15-04-05")))
	logFile, err := os.OpenFile(logFilePath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o666)
	if err != nil {
		return fmt.Errorf("open log file: %w", err)
	}

	console := tint.NewTextHandler(os.Stdout, &tint.Options{Level: level, TimeFormat: time.Stamp})
	file := tint.NewTextHandler(logFile, &tint.Options{Level: level, TimeFormat: time.Stamp, NoColor: true})
	slog.SetDefault(slog.New(slog.NewMultiHandler(console, file)))
	slog.Info("Logger initialized", slog.String("log_file", logFilePath), slog.String("log_level", level.String()))
	return nil
}
