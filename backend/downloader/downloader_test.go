package downloader

import "testing"

func TestNormalizeAndValidate(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		allowAny bool
		wantURL  string
		wantSite string
		wantErr  error
	}{
		{
			name:     "twitter with tracking params normalizes to x.com",
			input:    "https://twitter.com/someuser/status/1234567890?s=20&t=abc123",
			wantURL:  "https://x.com/someuser/status/1234567890",
			wantSite: "twitter",
		},
		{
			name:     "x.com trailing slash stripped",
			input:    "https://x.com/someuser/status/1234567890/",
			wantURL:  "https://x.com/someuser/status/1234567890",
			wantSite: "twitter",
		},
		{
			name:     "old reddit normalizes to www.reddit.com",
			input:    "https://old.reddit.com/r/videos/comments/abc123/test_post/?utm_source=share",
			wantURL:  "https://www.reddit.com/r/videos/comments/abc123/test_post",
			wantSite: "reddit",
		},
		{
			name:     "instagram reel strips igsh",
			input:    "https://instagram.com/reel/CxYz12345/?igsh=MTIzNA==",
			wantURL:  "https://www.instagram.com/reel/CxYz12345",
			wantSite: "instagram",
		},
		{
			name:    "unsupported site rejected by default",
			input:   "https://example.com/video/123",
			wantErr: ErrUnsupportedSite,
		},
		{
			name:     "unsupported site allowed when allowAny is true",
			input:    "https://example.com/video/123",
			allowAny: true,
			wantURL:  "https://example.com/video/123",
			wantSite: "other",
		},
		{
			name:    "invalid url rejected",
			input:   "not-a-url",
			wantErr: ErrInvalidURL,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotURL, gotSite, err := NormalizeAndValidate(tc.input, tc.allowAny)
			if tc.wantErr != nil {
				if err != tc.wantErr {
					t.Fatalf("expected error %v, got %v", tc.wantErr, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if gotURL != tc.wantURL {
				t.Errorf("URL = %q, want %q", gotURL, tc.wantURL)
			}
			if gotSite != tc.wantSite {
				t.Errorf("site = %q, want %q", gotSite, tc.wantSite)
			}
		})
	}
}

func TestShouldAutoGIF(t *testing.T) {
	tests := []struct {
		name string
		site string
		meta ytDlpMeta
		want bool
	}{
		{
			name: "twitter tweet_video without audio is auto-GIF",
			site: "twitter",
			meta: ytDlpMeta{Ext: "mp4", ACodec: "none", URL: "https://video.twimg.com/tweet_video/abc123.mp4"},
			want: true,
		},
		{
			name: "twitter regular video with audio stays mp4",
			site: "twitter",
			meta: ytDlpMeta{Ext: "mp4", ACodec: "mp4a.40.2", URL: "https://video.twimg.com/ext_tw_video/123/pu/vid/720x720/a.mp4"},
			want: false,
		},
		{
			name: "redgifs extractor is auto-GIF",
			site: "reddit",
			meta: ytDlpMeta{Ext: "mp4", ACodec: "none", ExtractorKey: "RedGifs"},
			want: true,
		},
		{
			name: "regular reddit video stays mp4",
			site: "reddit",
			meta: ytDlpMeta{Ext: "mp4", ACodec: "mp4a.40.2", URL: "https://v.redd.it/abc/DASH_720.mp4"},
			want: false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := shouldAutoGIF(tc.site, tc.meta); got != tc.want {
				t.Errorf("shouldAutoGIF = %v, want %v", got, tc.want)
			}
		})
	}
}
