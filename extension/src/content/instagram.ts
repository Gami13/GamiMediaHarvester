import { MARKER, attachOverlay, cleanUrl, hasGifBadge, observeDOM } from "./dom";

observeDOM(() => {
  for (const video of document.querySelectorAll("video")) {
    const host = video.parentElement;
    if (!host || host.hasAttribute(MARKER)) continue;
    host.setAttribute(MARKER, "1");
    const scope = video.closest("article, section, main") ?? document;
    attachOverlay(host, {
      site: "instagram",
      getMediaInfo: () => ({
        url: cleanUrl(scope.querySelector<HTMLAnchorElement>('a[href*="/reel/"], a[href*="/p/"], a[href*="/tv/"]')?.href || location.href),
        asGif: (video.currentSrc || video.src || "").toLowerCase().includes(".gif") || hasGifBadge(scope)
      })
    });
  }
});
