(() => {
  const { MARKER, cleanUrl, hasGifBadge, createDownloadButton, observeDOM } = window.GMH || {};
  if (!observeDOM) return;

  function extractTweetUrl(article) {
    const timeLink = article.querySelector("time")?.closest("a[href*='/status/']");
    if (timeLink?.href) return cleanUrl(timeLink.href);
    const statusLink = [...article.querySelectorAll("a[href*='/status/']")].find((a) => /\/status\/\d+/.test(a.getAttribute("href") || ""));
    if (statusLink?.href) return cleanUrl(statusLink.href);
    return /\/status\/\d+/.test(location.pathname) ? cleanUrl(location.href) : null;
  }

  function isTweetGif(article) {
    for (const v of article.querySelectorAll("video")) {
      const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
      if (src.includes("tweet_video")) return true;
    }
    return hasGifBadge(article.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"]'));
  }

  observeDOM(() => {
    for (const article of document.querySelectorAll(`article[data-testid="tweet"]:not([${MARKER}])`)) {
      if (!article.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"], video')) continue;
      const actionBar = article.querySelector('[role="group"]:last-of-type');
      if (!actionBar) continue;

      article.setAttribute(MARKER, "1");
      const wrap = Object.assign(document.createElement("div"), {
        style: "display:inline-flex;align-items:center;margin-left:4px"
      });
      wrap.appendChild(createDownloadButton({
        site: "twitter",
        inline: true,
        getMediaInfo: () => ({ url: extractTweetUrl(article), asGif: isTweetGif(article) })
      }));
      actionBar.appendChild(wrap);
    }
  });
})();
