import { MARKER, cleanUrl, createDownloadButton, hasGifBadge, observeDOM } from "./dom";

function isInsideQuotedTweet(el: Element, article: Element): boolean {
  const quoteCard = el.closest('[role="link"][tabindex="0"]');
  return Boolean(quoteCard && article.contains(quoteCard));
}

function ownMediaElements(article: Element): Element[] {
  return [...article.querySelectorAll('[data-testid="videoPlayer"], [data-testid="videoComponent"], video')].filter(
    (el) => !isInsideQuotedTweet(el, article)
  );
}

function extractTweetUrl(article: Element): string | null {
  const timeLink = article.querySelector("time")?.closest<HTMLAnchorElement>("a[href*='/status/']");
  if (timeLink?.href) return cleanUrl(timeLink.href);
  const statusLink = [...article.querySelectorAll<HTMLAnchorElement>("a[href*='/status/']")].find(
    (a) => !isInsideQuotedTweet(a, article) && /\/status\/\d+/.test(a.getAttribute("href") ?? "")
  );
  if (statusLink?.href) return cleanUrl(statusLink.href);
  return /\/status\/\d+/.test(location.pathname) ? cleanUrl(location.href) : null;
}

function isTweetGif(article: Element): boolean {
  for (const el of ownMediaElements(article)) {
    const v = el.tagName === "VIDEO" ? (el as HTMLVideoElement) : el.querySelector("video");
    const src = v?.currentSrc || v?.src || v?.querySelector("source")?.src || "";
    if (src.includes("tweet_video")) return true;
    if (hasGifBadge(el)) return true;
  }
  return false;
}

observeDOM(() => {
  for (const article of document.querySelectorAll(`article[data-testid="tweet"]:not([${MARKER}])`)) {
    if (!ownMediaElements(article).length) continue;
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
