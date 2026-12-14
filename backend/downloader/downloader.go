package downloader

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/gamimediaharvester/backend/cache"
	"github.com/gamimediaharvester/backend/config"
)

var (
	ErrInvalidURL      = errors.New("invalid media URL")
	ErrUnsupportedSite = errors.New("unsupported website (supported: twitter/x, reddit, instagram)")

	nonSafeRe      = regexp.MustCompile(`[^a-zA-Z0-9_-]+`)
	trackingParams = []string{"s", "t", "igsh", "igshid", "fbclid", "ref", "ref_src", "ref_url", "share_id", "rdt"}
)

type Request struct {
	URL   string
	AsGIF bool
	Site  string
}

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

func New(cfg config.Configuration, store *cache.Store) *Engine {
	return &Engine{cfg: cfg, store: store}
}

// NormalizeAndValidate parses, validates, and normalizes a media URL.
func NormalizeAndValidate(rawURL string, allowAnyDomain bool) (string, string, error) {
	u, err := url.Parse(strings.TrimSpace(rawURL))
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
		if slices.Contains([]string{"old.reddit.com", "np.reddit.com", "reddit.com", "m.reddit.com"}, host) {
			u.Host = "www.reddit.com"
		}
	case "instagram":
		u.Host = "www.instagram.com"
	}
	u.Scheme, u.Fragment = "https", ""

	q := u.Query()
	for k := range q {
		lk := strings.ToLower(k)
		if slices.Contains(trackingParams, lk) || strings.HasPrefix(lk, "utm_") {
			q.Del(k)
		}
	}
	u.RawQuery = q.Encode()
	u.Path = strings.TrimRight(u.Path, "/")
	return u.String(), site, nil
}

func detectSite(host string) string {
	match := func(domains ...string) bool {
		return slices.ContainsFunc(domains, func(d string) bool { return host == d || strings.HasSuffix(host, "."+d) })
	}
	switch {
	case match("twitter.com", "x.com", "vxtwitter.com", "fxtwitter.com"):
		return "twitter"
	case match("reddit.com", "redd.it", "redgifs.com"):
		return "reddit"
	case match("instagram.com", "instagr.am"):
		return "instagram"
	default:
		return ""
	}
}

// Download fetches media via yt-dlp (or returns a cached entry) and converts to GIF when requested.
func (e *Engine) Download(ctx context.Context, req Request) (*Result, error) {
	normalizedURL, site, err := NormalizeAndValidate(req.URL, e.cfg.AllowAnyDomain)
	if err != nil {
		return nil, err
	}
	if req.Site != "" && site == "other" {
		site = sanitizeToken(req.Site)
	}

	id := cache.Key(normalizedURL, req.AsGIF)
	defer e.store.LockKey(id)()

	if entry, mediaPath, err := e.store.Get(ctx, id); err == nil {
		return &Result{Entry: *entry, MediaPath: mediaPath, Cached: true}, nil
	}

	tmpDir, err := os.MkdirTemp(e.store.Dir(), "job-*")
	if err != nil {
		return nil, fmt.Errorf("create temp job dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	finalPath, meta, err := e.runYtDlp(ctx, normalizedURL, tmpDir, req.AsGIF)
	if err != nil {
		return nil, err
	}

	ext := cmp.Or(strings.TrimPrefix(strings.ToLower(filepath.Ext(finalPath)), "."), "mp4")
	isGIF := ext == "gif"
	if (req.AsGIF || shouldAutoGIF(site, meta)) && !isGIF {
		gifPath := filepath.Join(tmpDir, "converted.gif")
		if err := e.convertToGIF(ctx, finalPath, gifPath); err != nil {
			return nil, err
		}
		finalPath, ext, isGIF = gifPath, "gif", true
	}

	storedName := id + "." + ext
	destPath := filepath.Join(e.store.Dir(), storedName)
	if err := os.Rename(finalPath, destPath); err != nil {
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
		ContentType:   cmp.Or(mime.TypeByExtension("."+ext), "application/octet-stream"),
		SizeBytes:     stat.Size(),
		AsGIF:         isGIF,
		CreatedAt:     time.Now().UTC(),
	}
	if err := e.store.Put(ctx, entry); err != nil {
		_ = os.Remove(destPath)
		return nil, err
	}
	return &Result{Entry: entry, MediaPath: destPath, Cached: false}, nil
}

type ytDlpMeta struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	Uploader     string `json:"uploader"`
	UploaderID   string `json:"uploader_id"`
	Ext          string `json:"ext"`
	ACodec       string `json:"acodec"`
	URL          string `json:"url"`
	WebpageURL   string `json:"webpage_url"`
	ExtractorKey string `json:"extractor_key"`
	Filename     string `json:"filename"`
	Fallback     string `json:"_filename"`
}

// shouldAutoGIF detects MP4-backed GIFs from yt-dlp metadata.
func shouldAutoGIF(site string, meta ytDlpMeta) bool {
	if strings.EqualFold(meta.Ext, "gif") {
		return true
	}
	ext := strings.ToLower(meta.ExtractorKey)
	if slices.ContainsFunc([]string{"redgifs", "giphy", "tenor"}, func(s string) bool { return strings.Contains(ext, s) }) {
		return true
	}
	combined := strings.ToLower(meta.URL + " " + meta.WebpageURL)
	return meta.ACodec == "none" && (strings.Contains(combined, ".gif") || (site == "twitter" && strings.Contains(combined, "tweet_video")))
}

func (e *Engine) runYtDlp(ctx context.Context, mediaURL, tmpDir string, asGIF bool) (string, ytDlpMeta, error) {
	args := []string{
		"--no-playlist", "--no-warnings", "--no-progress", "--no-simulate",
		"--print-json", "--restrict-filenames",
		"-o", filepath.Join(tmpDir, "media.%(ext)s"),
	}
	if asGIF {
		args = append(args, "-f", "bestvideo[ext=mp4]/best[ext=mp4]/best")
	} else {
		args = append(args, "-f", "bv*+ba/b", "--merge-output-format", "mp4")
	}
	if cf := e.cfg.ActiveCookiesFile(); cf != "" {
		args = append(args, "--cookies", cf)
	} else if e.cfg.CookiesFromBrowser != "" {
		args = append(args, "--cookies-from-browser", e.cfg.CookiesFromBrowser)
	}
	if e.cfg.ProxyURL != "" {
		args = append(args, "--proxy", e.cfg.ProxyURL)
	}
	if e.cfg.FFmpegPath != "" && e.cfg.FFmpegPath != "ffmpeg" {
		args = append(args, "--ffmpeg-location", e.cfg.FFmpegPath)
	}

	stdout, err := runCmd(ctx, e.cfg.YtDlpPath, append(args, mediaURL)...)
	if err != nil {
		return "", ytDlpMeta{}, fmt.Errorf("yt-dlp failed: %w", err)
	}

	var meta ytDlpMeta
	_ = json.Unmarshal(bytes.TrimSpace(stdout), &meta)
	for _, p := range []string{meta.Filename, meta.Fallback} {
		if p != "" {
			if _, err := os.Stat(p); err == nil {
				return p, meta, nil
			}
		}
	}
	matches, _ := filepath.Glob(filepath.Join(tmpDir, "media.*"))
	for _, m := range matches {
		if !strings.HasSuffix(m, ".part") && !strings.HasSuffix(m, ".ytdl") {
			return m, meta, nil
		}
	}
	return "", meta, errors.New("yt-dlp completed but no media file was produced")
}

func (e *Engine) convertToGIF(ctx context.Context, inputPath, outputPath string) error {
	vf := fmt.Sprintf(
		"fps=%d,scale='min(%d,iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle",
		e.cfg.GifFPS, e.cfg.GifMaxWidth,
	)
	if _, err := runCmd(ctx, e.cfg.FFmpegPath, "-y", "-v", "error", "-i", inputPath, "-vf", vf, "-loop", "0", outputPath); err != nil {
		return fmt.Errorf("ffmpeg gif conversion failed: %w", err)
	}
	return nil
}

// ToolVersions probes yt-dlp and ffmpeg versions for health diagnostics.
func (e *Engine) ToolVersions(ctx context.Context) (string, string) {
	probeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	probe := func(bin, flag string) string {
		out, err := runCmd(probeCtx, bin, flag)
		if err != nil {
			return "unavailable"
		}
		first, _, _ := strings.Cut(strings.TrimSpace(string(out)), "\n")
		return first
	}
	return probe(e.cfg.YtDlpPath, "--version"), probe(e.cfg.FFmpegPath, "-version")
}

func runCmd(ctx context.Context, bin string, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, bin, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		return nil, errors.New(cmp.Or(strings.TrimSpace(stderr.String()), err.Error()))
	}
	return stdout.Bytes(), nil
}

func sanitizeToken(s string) string {
	s = strings.Trim(nonSafeRe.ReplaceAllString(strings.TrimSpace(s), "_"), "_-")
	return s[:min(len(s), 40)]
}

func buildFilename(site string, meta ytDlpMeta, fallbackID, ext string) string {
	parts := slices.DeleteFunc([]string{
		sanitizeToken(site),
		cmp.Or(sanitizeToken(meta.UploaderID), sanitizeToken(meta.Uploader)),
		cmp.Or(sanitizeToken(meta.ID), fallbackID[:12]),
	}, func(s string) bool { return s == "" })
	return strings.Join(parts, "_") + "." + ext
}
