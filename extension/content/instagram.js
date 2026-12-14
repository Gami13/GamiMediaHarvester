(() => {
  const { MARKER, cleanUrl, hasGifBadge, attachOverlay, observeDOM } = window.GMH || {};
  if (!observeDOM) return;

  function extractUrl(container) {
    const link = container?.querySelector('a[href*="/reel/"], a[href*="/p/"], a[href*="/tv/"]');
    return cleanUrl(link?.href || location.href);
  }

  observeDOM(() => {
    for (const video of document.querySelectorAll("video")) {
      const host = video.parentElement;
      if (!host || host.hasAttribute(MARKER)) continue;
      host.setAttribute(MARKER, "1");

      const scope = video.closest("article, section, main") || document;
      attachOverlay(host, {
        site: "instagram",
        getMediaInfo: () => ({
          url: extractUrl(scope),
          asGif: (video.currentSrc || video.src || "").toLowerCase().includes(".gif") || hasGifBadge(scope)
        })
      });
    }
  });
})();
