(() => {
  if (!window.GMH) return;

  const MARKER_ATTR = "data-gmh-injected";

  function extractInstagramUrl(container) {
    // Look for canonical /reel/ or /p/ links inside the post container.
    const link = container.querySelector('a[href*="/reel/"], a[href*="/p/"], a[href*="/tv/"]');
    if (link && link.href) {
      return link.href.split("?")[0];
    }
    if (/\/(reel|reels|p|tv)\//.test(window.location.pathname)) {
      return window.location.href.split("?")[0];
    }
    return window.location.href.split("?")[0];
  }

  function detectInstagramGif(container) {
    const video = container.querySelector("video");
    if (video) {
      const src = (video.currentSrc || video.src || "").toLowerCase();
      if (src.includes(".gif")) return true;
    }
    const labels = container.querySelectorAll("span, div");
    for (const el of labels) {
      if (el.childElementCount === 0 && el.textContent && el.textContent.trim() === "GIF") {
        return true;
      }
    }
    return false;
  }

  function scanInstagram() {
    // 1. Feed & modal <article> posts containing video.
    const articles = document.querySelectorAll(`article:not([${MARKER_ATTR}])`);
    for (const article of articles) {
      const video = article.querySelector("video");
      if (!video) continue;

      article.setAttribute(MARKER_ATTR, "1");

      const btn = window.GMH.createDownloadButton({
        site: "instagram",
        extraClass: "gmh-overlay-btn",
        getMediaInfo: () => ({
          url: extractInstagramUrl(article),
          asGif: detectInstagramGif(article)
        })
      });

      const host = video.parentElement || article;
      host.classList.add("gmh-overlay-anchor");
      host.appendChild(btn);
    }

    // 2. Standalone Reels feed (videos outside <article>).
    const videos = document.querySelectorAll("video");
    for (const video of videos) {
      if (video.closest("article")) continue;
      const host = video.parentElement;
      if (!host || host.hasAttribute(MARKER_ATTR)) continue;

      host.setAttribute(MARKER_ATTR, "1");
      host.classList.add("gmh-overlay-anchor");

      const btn = window.GMH.createDownloadButton({
        site: "instagram",
        extraClass: "gmh-overlay-btn",
        getMediaInfo: () => ({
          url: extractInstagramUrl(host.closest("section, main") || document),
          asGif: detectInstagramGif(host)
        })
      });

      host.appendChild(btn);
    }
  }

  window.GMH.observeDOM(scanInstagram);
})();
