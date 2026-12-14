(() => {
  if (!window.GMH) return;

  const MARKER_ATTR = "data-gmh-injected";

  function extractTweetUrl(article) {
    // Prefer the timestamp link (always belongs to this tweet, not a quoted tweet).
    const timeEl = article.querySelector("time");
    if (timeEl) {
      const link = timeEl.closest("a[href*='/status/']");
      if (link && link.href) {
        return link.href.split("?")[0];
      }
    }
    const statusLinks = article.querySelectorAll("a[href*='/status/']");
    for (const a of statusLinks) {
      if (/\/status\/\d+/.test(a.getAttribute("href") || "")) {
        return a.href.split("?")[0];
      }
    }
    if (/\/status\/\d+/.test(window.location.pathname)) {
      return window.location.href.split("?")[0];
    }
    return null;
  }

  function isTweetGif(article) {
    // 1. Twitter/X hosts MP4-backed GIFs on video.twimg.com/tweet_video/...
    const videos = article.querySelectorAll("video");
    for (const video of videos) {
      const src = video.currentSrc || video.src || "";
      if (src.includes("tweet_video")) {
        return true;
      }
      const sourceEl = video.querySelector("source");
      if (sourceEl && (sourceEl.src || "").includes("tweet_video")) {
        return true;
      }
    }

    // 2. Check for Twitter's "GIF" badge inside the video player container.
    const player = article.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"]');
    if (player) {
      const spans = player.querySelectorAll("span, div");
      for (const el of spans) {
        if (el.childElementCount === 0 && el.textContent && el.textContent.trim() === "GIF") {
          return true;
        }
      }
    }
    return false;
  }

  function hasVideoOrGif(article) {
    return Boolean(
      article.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"], video')
    );
  }

  function scanTweets() {
    const articles = document.querySelectorAll(`article[data-testid="tweet"]:not([${MARKER_ATTR}])`);
    for (const article of articles) {
      if (!hasVideoOrGif(article)) continue;

      const actionBar = article.querySelector('[role="group"]:last-of-type');
      if (!actionBar) continue;

      article.setAttribute(MARKER_ATTR, "1");

      const btn = window.GMH.createDownloadButton({
        site: "twitter",
        inline: true,
        getMediaInfo: () => ({
          url: extractTweetUrl(article),
          asGif: isTweetGif(article)
        })
      });

      const wrapper = document.createElement("div");
      wrapper.style.display = "inline-flex";
      wrapper.style.alignItems = "center";
      wrapper.style.marginLeft = "4px";
      wrapper.appendChild(btn);
      actionBar.appendChild(wrapper);
    }
  }

  window.GMH.observeDOM(scanTweets);
})();
