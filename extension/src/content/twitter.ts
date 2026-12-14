import { el } from "../shared";
import { cleanUrl, createDownloadButton, hasGifBadge, observeDOM } from "./dom";

const isQuoted = (node: Element, article: Element): boolean => {
  const card = node.closest('[role="link"][tabindex="0"]');
  return Boolean(card && card !== article && article.contains(card) && card.querySelector('[data-testid="User-Name"]'));
};

const ownMedia = (article: Element): Element[] =>
  [...article.querySelectorAll('[data-testid="videoPlayer"], [data-testid="videoComponent"], video')].filter((n) => !isQuoted(n, article));

function extractTweetUrl(article: Element): string | null {
  const href =
    [...article.querySelectorAll("time")].find((t) => !isQuoted(t, article))?.closest<HTMLAnchorElement>("a[href*='/status/']")?.href ||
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

function findMountPoint(article: Element): { target: Element; isMetaRow: boolean } | null {
  const articleW = article.getBoundingClientRect().width;
  if (articleW < 100) return null;

  // Tweet detail page: right side of the "7:24 AM · Date · Views" metadata row.
  const detailTime = [...article.querySelectorAll("time")].find(
    (t) => !t.closest('[data-testid="User-Name"]') && !isQuoted(t, article)
  );
  if (detailTime) {
    let cur: Element | null = (detailTime.closest("a") ?? detailTime).parentElement;
    let best: Element | null = null;
    while (cur && cur !== article && !cur.querySelector('[role="group"], video, [data-testid="videoPlayer"]')) {
      if (cur.tagName === "DIV") {
        best = cur;
        if (cur.getBoundingClientRect().width >= articleW * 0.7) return { target: cur, isMetaRow: true };
      }
      cur = cur.parentElement;
    }
    if (best) return { target: best, isMetaRow: true };
  }

  // Timeline feed fallback: right side of the tweet action bar.
  const bar =
    article.querySelector('[data-testid="bookmark"], [data-testid="like"], [data-testid="reply"]')?.closest('[role="group"]') ??
    article.querySelector('[role="group"]');
  return bar ? { target: bar, isMetaRow: false } : null;
}

observeDOM(() => {
  for (const article of document.querySelectorAll('article[data-testid="tweet"]')) {
    if (article.querySelector(".gmh-btn") || !ownMedia(article).length) continue;
    const mount = findMountPoint(article);
    if (!mount) continue;

    const btn = createDownloadButton({
      site: "twitter",
      inline: !mount.isMetaRow,
      getMediaInfo: () => ({ url: extractTweetUrl(article), asGif: isTweetGif(article) })
    });

    if (mount.isMetaRow) {
      mount.target.classList.add("gmh-x-meta-row");
      mount.target.appendChild(el("div", { className: "gmh-wrap gmh-wrap--right" }, btn));
    } else {
      mount.target.appendChild(el("div", { className: "gmh-wrap" }, btn));
    }
  }
});
