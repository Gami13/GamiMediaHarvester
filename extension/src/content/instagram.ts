import { MARKER, attachOverlay, cleanUrl, hasGifBadge, observeDOM } from "./dom";

function extractUrl(container: ParentNode): string {
  const link = container.querySelector<HTMLAnchorElement>('a[href*="/reel/"], a[href*="/p/"], a[href*="/tv/"]');
  return cleanUrl(link?.href || location.href);
}

observeDOM(() => {
  for (const video of document.querySelectorAll("video")) {
    const host = video.parentElement;
    if (!host || host.hasAttribute(MARKER)) continue;
    host.setAttribute(MARKER, "1");

    const scope = video.closest("article, section, main") ?? document;
    attachOverlay(host, {
      site: "instagram",
      getMediaInfo: () => ({
        url: extractUrl(scope),
        asGif: (video.currentSrc || video.src || "").toLowerCase().includes(".gif") || hasGifBadge(scope)
      })
    });
  }
});
