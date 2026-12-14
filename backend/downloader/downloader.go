package downloader

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
)

var (
	ErrInvalidURL      = errors.New("invalid media URL")
	ErrUnsupportedSite = errors.New("unsupported website (supported: twitter/x, reddit, instagram)")
)

// Request specifies a media download job.
type Request struct {
	URL   string
	AsGIF bool
	Site  string
}

// Result describes a completed or cached download.
type Result struct {
	Entry     cache.Entry
	MediaPath string
	Cached    bool
}

// Engine coordinates yt-dlp, ffmpeg, and the cache store.
type Engine struct {
	cfg   config.Configuration
	store *cache.Store
}

// New creates a new Engine.
func New(cfg config.Configuration, store *cache.Store) *Engine {
	return &Engine{
		cfg:   cfg,
		store: store,
	}
}

// NormalizeAndValidate parses, validates, and normalizes a media URL.
func NormalizeAndValidate(rawURL string, allowAnyDomain bool) (string, string, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return "", "", ErrInvalidURL
	}
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", "", ErrInvalidURL
	}

	host := strings.ToLower(u.Hostname())
	site := detectSite(host)
	if site == "" {
		if !allowAnyDomain {
			return "", "", ErrUnsupportedSite
		}
		site = "other"
	}

	switch site {
	case "twitter":
		u.Host = "x.com"
	case "reddit":
		if host == "old.reddit.com" || host == "np.reddit.com" || host == "reddit.com" || host == "m.reddit.com" {
			u.Host = "www.reddit.com"
		}
	case "instagram":
		u.Host = "www.instagram.com"
	}
	u.Scheme = "https"
	u.Fragment = ""

	q := u.Query()
	for k := range q {
		lk := strings.ToLower(k)
		if strings.HasPrefix(lk, "utm_") ||
			lk == "s" || lk == "t" ||
			lk == "igsh" || lk == "igshid" ||
			lk == "fbclid" || lk == "ref" ||
			lk == "ref_src" || lk == "ref_url" ||
			lk == "share_id" || lk == "rdt" {
			q.Del(k)
		}
	}
	u.RawQuery = q.Encode()
	u.Path = strings.TrimRight(u.Path, "/")

	return u.String(), site, nil
}

func detectSite(host string) string {
	switch {
	case host == "twitter.com" || strings.HasSuffix(host, ".twitter.com"),
		host == "x.com" || strings.HasSuffix(host, ".x.com"),
		host == "vxtwitter.com" || host == "fxtwitter.com":
		return "twitter"
	case host == "reddit.com" || strings.HasSuffix(host, ".reddit.com"),
		host == "redd.it" || strings.HasSuffix(host, ".redd.it"),
		host == "redgifs.com" || strings.HasSuffix(host, ".redgifs.com"):
		return "reddit"
	case host == "instagram.com" || strings.HasSuffix(host, ".instagram.com"),
		host == "instagr.am":
		return "instagram"
	default:
		return ""
	}
}

// Download fetches media via yt-dlp (or returns a cached entry) and converts to GIF when requested.
func (e *Engine) Download(ctx context.Context, req Request) (*Result, error) {
	normalizedURL, detectedSite, err := NormalizeAndValidate(req.URL, e.cfg.AllowAnyDomain)
	if err != nil {
		return nil, err
	}
	site := detectedSite
	if req.Site != "" && detectedSite == "other" {
		site = sanitizeToken(req.Site)
	}

	id := cache.Key(normalizedURL, req.AsGIF)
	unlock := e.store.LockKey(id)
	defer unlock()

	if entry, mediaPath, err := e.store.Get(ctx, id); err == nil {
		return &Result{
			Entry:     *entry,
			MediaPath: mediaPath,
			Cached:    true,
		}, nil
	}

	tmpDir, err := os.MkdirTemp(e.store.Dir(), "job-*")
	if err != nil {
		return nil, fmt.Errorf("create temp job dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	downloadedPath, meta, err := e.runYtDlp(ctx, normalizedURL, tmpDir, req.AsGIF)
	if err != nil {
		return nil, err
	}

	finalPath := downloadedPath
	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(downloadedPath)), ".")
	isGIF := ext == "gif"

	if req.AsGIF && !isGIF {
		gifPath := filepath.Join(tmpDir, "converted.gif")
		if err := e.convertToGIF(ctx, downloadedPath, gifPath); err != nil {
			return nil, err
		}
		finalPath = gifPath
		ext = "gif"
		isGIF = true
	}

	if ext == "" {
		if isGIF {
			ext = "gif"
		} else {
			ext = "mp4"
		}
	}

	storedName := fmt.Sprintf("%s.%s", id, ext)
	destPath := filepath.Join(e.store.Dir(), storedName)
	if err := moveFile(finalPath, destPath); err != nil {
		return nil, fmt.Errorf("store media in cache: %w", err)
	}

	stat, err := os.Stat(destPath)
	if err != nil {
		return nil, fmt.Errorf("stat stored media: %w", err)
	}

	entry := cache.Entry{
		ID:            id,
		NormalizedURL: normalizedURL,
		SourceURL:     req.URL,
		Site:          site,
		Title:         meta.Title,
		Filename:      buildFilename(site, meta, id, ext),
		StoredFile:    storedName,
		ContentType:   contentTypeForExt(ext),
		SizeBytes:     stat.Size(),
		AsGIF:         isGIF,
		CreatedAt:     time.Now().UTC(),
	}

	if err := e.store.Put(ctx, entry); err != nil {
		_ = os.Remove(destPath)
		return nil, err
	}

	return &Result{
		Entry:     entry,
		MediaPath: destPath,
		Cached:    false,
	}, nil
}

type ytDlpMeta struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	Uploader   string `json:"uploader"`
	UploaderID string `json:"uploader_id"`
	Ext        string `json:"ext"`
}

func (e *Engine) runYtDlp(ctx context.Context, mediaURL, tmpDir string, asGIF bool) (string, ytDlpMeta, error) {
	outputTemplate := filepath.Join(tmpDir, "media.%(ext)s")
	args := []string{
		"--no-playlist",
		"--no-warnings",
		"--no-progress",
		"--write-info-json",
		"--restrict-filenames",
		"-o", outputTemplate,
	}

	if asGIF {
		args = append(args, "-f", "bestvideo[ext=mp4]/best[ext=mp4]/best")
	} else {
		args = append(args, "-f", "bv*+ba/b", "--merge-output-format", "mp4")
	}

	if e.cfg.CookiesFile != "" {
		args = append(args, "--cookies", e.cfg.CookiesFile)
	} else if e.cfg.CookiesFromBrowser != "" {
		args = append(args, "--cookies-from-browser", e.cfg.CookiesFromBrowser)
	}

	if e.cfg.FFmpegPath != "" && e.cfg.FFmpegPath != "ffmpeg" {
		args = append(args, "--ffmpeg-location", e.cfg.FFmpegPath)
	}

	args = append(args, mediaURL)

	cmd := exec.CommandContext(ctx, e.cfg.YtDlpPath, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		errMsg := strings.TrimSpace(stderr.String())
		if errMsg == "" {
			errMsg = err.Error()
		}
		return "", ytDlpMeta{}, fmt.Errorf("yt-dlp failed: %s", errMsg)
	}

	entries, err := os.ReadDir(tmpDir)
	if err != nil {
		return "", ytDlpMeta{}, fmt.Errorf("read temp dir: %w", err)
	}

	var mediaPath string
	var meta ytDlpMeta
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		fullPath := filepath.Join(tmpDir, name)
		if strings.HasSuffix(name, ".info.json") {
			if raw, err := os.ReadFile(fullPath); err == nil {
				_ = json.Unmarshal(raw, &meta)
			}
			continue
		}
		if strings.HasPrefix(name, "media.") && !strings.HasSuffix(name, ".part") && !strings.HasSuffix(name, ".ytdl") {
			mediaPath = fullPath
		}
	}

	if mediaPath == "" {
		return "", ytDlpMeta{}, errors.New("yt-dlp completed but no media file was produced")
	}
	return mediaPath, meta, nil
}

func (e *Engine) convertToGIF(ctx context.Context, inputPath, outputPath string) error {
	fps := e.cfg.GifFPS
	if fps <= 0 {
		fps = 15
	}
	maxWidth := e.cfg.GifMaxWidth
	if maxWidth <= 0 {
		maxWidth = 720
	}

	vf := fmt.Sprintf(
		"fps=%d,scale='min(%d,iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
		fps, maxWidth,
	)

	args := []string{
		"-y",
		"-v", "error",
		"-i", inputPath,
		"-vf", vf,
		"-loop", "0",
		outputPath,
	}

	cmd := exec.CommandContext(ctx, e.cfg.FFmpegPath, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		errMsg := strings.TrimSpace(stderr.String())
		if errMsg == "" {
			errMsg = err.Error()
		}
		return fmt.Errorf("ffmpeg gif conversion failed: %s", errMsg)
	}
	return nil
}

// ToolVersions probes yt-dlp and ffmpeg versions for health diagnostics.
func (e *Engine) ToolVersions(ctx context.Context) (ytDlpVer string, ffmpegVer string) {
	probeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	if out, err := exec.CommandContext(probeCtx, e.cfg.YtDlpPath, "--version").Output(); err == nil {
		ytDlpVer = strings.TrimSpace(string(out))
	} else {
		ytDlpVer = "unavailable"
	}

	if out, err := exec.CommandContext(probeCtx, e.cfg.FFmpegPath, "-version").Output(); err == nil {
		line := strings.SplitN(strings.TrimSpace(string(out)), "\n", 2)[0]
		ffmpegVer = strings.TrimSpace(line)
	} else {
		ffmpegVer = "unavailable"
	}
	return ytDlpVer, ffmpegVer
}

var nonSafeRe = regexp.MustCompile(`[^a-zA-Z0-9_-]+`)

func sanitizeToken(s string) string {
	s = strings.TrimSpace(s)
	s = nonSafeRe.ReplaceAllString(s, "_")
	s = strings.Trim(s, "_-")
	if len(s) > 40 {
		s = s[:40]
	}
	return s
}

func buildFilename(site string, meta ytDlpMeta, fallbackID, ext string) string {
	parts := []string{}
	if s := sanitizeToken(site); s != "" {
		parts = append(parts, s)
	}
	author := sanitizeToken(meta.UploaderID)
	if author == "" {
		author = sanitizeToken(meta.Uploader)
	}
	if author != "" {
		parts = append(parts, author)
	}
	mediaID := sanitizeToken(meta.ID)
	if mediaID == "" {
		mediaID = fallbackID[:12]
	}
	parts = append(parts, mediaID)
	return strings.Join(parts, "_") + "." + ext
}

func contentTypeForExt(ext string) string {
	switch strings.ToLower(ext) {
	case "gif":
		return "image/gif"
	case "mp4", "m4v":
		return "video/mp4"
	case "webm":
		return "video/webm"
	case "mov":
		return "video/quicktime"
	default:
		return "application/octet-stream"
	}
}

func moveFile(src, dst string) error {
	if err := os.Rename(src, dst); err == nil {
		return nil
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		_ = os.Remove(dst)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(dst)
		return err
	}
	_ = os.Remove(src)
	return nil
}
