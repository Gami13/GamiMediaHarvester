import { el } from "../shared";
import { MARKER, cleanUrl, createDownloadButton, hasGifBadge, observeDOM } from "./dom";

const isQuoted = (node: Element, article: Element): boolean => {
  const card = node.closest('[role="link"][tabindex="0"]');
  return Boolean(card && article.contains(card));
};

const ownMedia = (article: Element): Element[] =>
  [...article.querySelectorAll('[data-testid="videoPlayer"], [data-testid="videoComponent"], video')].filter((n) => !isQuoted(n, article));

function extractTweetUrl(article: Element): string | null {
  const href =
    article.querySelector("time")?.closest<HTMLAnchorElement>("a[href*='/status/']")?.href ||
    [...article.querySelectorAll<HTMLAnchorElement>("a[href*='/status/']")].find(
      (a) => !isQuoted(a, article) && /\/status\/\d+/.test(a.getAttribute("href") ?? "")
    )?.href;
  return href ? cleanUrl(href) : /\/status\/\d+/.test(location.pathname) ? cleanUrl(location.href) : null;
}

const isTweetGif = (article: Element): boolean =>
  ownMedia(article).some((node) => {
    const v = node.tagName === "VIDEO" ? (node as HTMLVideoElement) : node.querySelector("video");
    return (v?.currentSrc || v?.src || v?.querySelector("source")?.src || "").includes("tweet_video") || hasGifBadge(node);
  });

observeDOM(() => {
  for (const article of document.querySelectorAll(`article[data-testid="tweet"]:not([${MARKER}])`)) {
    const actionBar = ownMedia(article).length ? article.querySelector('[role="group"]:last-of-type') : null;
    if (!actionBar) continue;
    article.setAttribute(MARKER, "1");
    actionBar.appendChild(
      el("div", { className: "gmh-wrap" }, createDownloadButton({
        site: "twitter",
        inline: true,
        getMediaInfo: () => ({ url: extractTweetUrl(article), asGif: isTweetGif(article) })
      }))
    );
  }
});
