import { el } from "../shared";
import { cleanUrl, createDownloadButton, hasGifBadge, observeDOM } from "./dom";

const isQuoted = (node: Element, article: Element): boolean => {
  const card = node.closest('[role="link"][tabindex="0"]');
  return Boolean(card && card !== article && article.contains(card) && card.querySelector('time, a[href*="/status/"], [data-testid="User-Name"]'));
};

const ownVideos = (article: Element): HTMLVideoElement[] =>
  [...article.querySelectorAll("video")].filter((v) => !isQuoted(v, article));

function extractTweetUrl(article: Element): string | null {
  const href =
    [...article.querySelectorAll("time")].find((t) => !isQuoted(t, article))?.closest<HTMLAnchorElement>("a[href*='/status/']")?.href ||
    [...article.querySelectorAll<HTMLAnchorElement>("a[href*='/status/']")].find(
      (a) => !isQuoted(a, article) && /\/status\/\d+/.test(a.getAttribute("href") ?? "")
    )?.href;
  return href ? cleanUrl(href) : /\/status\/\d+/.test(location.pathname) ? cleanUrl(location.href) : null;
}

const isTweetGif = (article: Element): boolean =>
  ownVideos(article).some((v) => {
    const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
    return src.includes("tweet_video") || hasGifBadge(v.closest('[data-testid="videoPlayer"], [data-testid="videoComponent"]') ?? v.parentElement);
  });

function findMountPoint(article: Element, video: HTMLVideoElement): { target: Element; isMetaRow: boolean } | null {
  const articleW = article.getBoundingClientRect().width;
  if (articleW < 100) return null;

  // Tweet detail page: <time> row sits below the video ("7:24 AM · Date · Views").
  const videoBottom = video.getBoundingClientRect().bottom;
  const detailTime = [...article.querySelectorAll("time")].find(
    (t) => !isQuoted(t, article) && t.getBoundingClientRect().top >= videoBottom - 20
  );
  if (detailTime) {
    let cur: Element | null = (detailTime.closest("a") ?? detailTime).parentElement;
    let best: Element | null = null;
    while (cur && cur !== article && !cur.querySelector('[role="group"], video')) {
      if (cur.tagName === "DIV") {
        best = cur;
        if (cur.getBoundingClientRect().width >= articleW * 0.7) return { target: cur, isMetaRow: true };
      }
      cur = cur.parentElement;
    }
    if (best) return { target: best, isMetaRow: true };
  }

  // Timeline feed fallback: ARIA action bar ([role="group"]) below the video.
  const groups = [...article.querySelectorAll('[role="group"]')].filter((g) => !isQuoted(g, article));
  const bar = groups[groups.length - 1];
  return bar ? { target: bar, isMetaRow: false } : null;
}

observeDOM(() => {
  for (const article of document.querySelectorAll("article")) {
    if (article.querySelector(".gmh-btn")) continue;
    const videos = ownVideos(article);
    if (!videos[0]) continue;
    const mount = findMountPoint(article, videos[0]);
    if (!mount) continue;

    const btn = createDownloadButton({
      site: "twitter",
      inline: true,
      getMediaInfo: () => ({ url: extractTweetUrl(article), asGif: isTweetGif(article) })
    });

    // Match the exact color & size of X's neighboring action-bar SVG icons.
    const refSvg = mount.target.querySelector("svg") ?? article.querySelector('[role="group"] svg');
    if (refSvg) {
      const cs = getComputedStyle(refSvg);
      btn.style.setProperty("--gmh-icon-color", cs.color);
      const sz = parseFloat(cs.width);
      if (sz >= 16 && sz <= 26) btn.style.setProperty("--gmh-icon-size", `${sz}px`);
    }

    if (mount.isMetaRow) {
      mount.target.classList.add("gmh-x-meta-row");
      mount.target.appendChild(el("div", { className: "gmh-wrap gmh-wrap--right" }, btn));
    } else {
      mount.target.appendChild(el("div", { className: "gmh-wrap" }, btn));
    }
  }
});
