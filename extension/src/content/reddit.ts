import { el } from "../shared";
import { MARKER, attachOverlay, cleanUrl, createDownloadButton, observeDOM } from "./dom";

const isGifUrl = (u = ""): boolean => /\.(gifv?)(\?|$)|redgifs\.com|giphy\.com|tenor\.com/i.test(u);
const absUrl = (permalink: string | null): string => (permalink ? new URL(permalink, location.origin).toString() : cleanUrl(location.href));

const SHADOW_CSS = `
.gmh-reddit-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  height: var(--gmh-r-h, 32px); padding: 0 12px; margin-left: auto; border: none; border-radius: 9999px;
  background: var(--gmh-r-bg, rgba(255, 255, 255, 0.1)); color: var(--gmh-r-fg, #fff);
  font: var(--gmh-r-font, 600 12px/1 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
  cursor: pointer; transition: filter 0.15s, background-color 0.15s; user-select: none; flex-shrink: 0;
}
.gmh-reddit-btn:hover { filter: brightness(1.18); }
.gmh-reddit-btn svg { width: 16px; height: 16px; flex-shrink: 0; }
.gmh-reddit-btn .gmh-badge { font-size: 11px; font-weight: 700; letter-spacing: 0.03em; }
.gmh-reddit-btn.gmh-btn--loading { pointer-events: none; opacity: 0.8; }
.gmh-reddit-btn.gmh-btn--loading svg { animation: gmh-r-spin 0.85s linear infinite; }
.gmh-reddit-btn.gmh-btn--success { background: #00ba7c !important; color: #fff !important; }
.gmh-reddit-btn.gmh-btn--error { background: #f4212e !important; color: #fff !important; }
@keyframes gmh-r-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
`;

function findActionRow(root: ShadowRoot): { row: Element; refBtn: Element | null } | null {
  const row =
    root.querySelector('[data-testid="action-row"]') ??
    root.querySelector('div[class*="action-row"]') ??
    root.querySelector('[name="comments-action-button"], a[data-post-click-location="comments-button"], shreddit-post-share-button')?.closest("div.flex, div[class*='flex']");
  if (!row) return null;
  const refBtn =
    row.querySelector('a[data-post-click-location="comments-button"], button[name="comments-action-button"], button') ??
    row.querySelector("shreddit-post-share-button")?.shadowRoot?.querySelector("button") ??
    null;
  return { row, refBtn };
}

function copyPillStyle(btn: HTMLButtonElement, refBtn: Element | null): void {
  if (!refBtn) return;
  const cs = getComputedStyle(refBtn);
  if (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)") btn.style.setProperty("--gmh-r-bg", cs.backgroundColor);
  if (cs.color) btn.style.setProperty("--gmh-r-fg", cs.color);
  const h = refBtn.getBoundingClientRect().height;
  if (h >= 24 && h <= 44) btn.style.setProperty("--gmh-r-h", `${h}px`);
  if (cs.font) btn.style.setProperty("--gmh-r-font", cs.font);
}

observeDOM(() => {
  for (const post of document.querySelectorAll("shreddit-post")) {
    if (post.shadowRoot?.querySelector(".gmh-btn") || post.querySelector(".gmh-btn")) continue;
    const type = (post.getAttribute("post-type") ?? "").toLowerCase();
    const href = post.getAttribute("content-href") ?? "";
    const hasPlayer = Boolean(post.querySelector("shreddit-player, shreddit-player-2, shreddit-async-loader[bundlename*='player'], video"));
    if (type !== "video" && type !== "gif" && !hasPlayer && !href.includes("v.redd.it") && !isGifUrl(href)) continue;

    const getMediaInfo = () => {
      const p = post.querySelector("shreddit-player, shreddit-player-2");
      const pSrc = p?.getAttribute("src") ?? "";
      const pGif = Boolean(p && (p.hasAttribute("gif") || p.getAttribute("is-gif") === "true" || isGifUrl(pSrc)));
      // Prefer direct v.redd.it HLS/DASH stream URL to bypass Reddit API IP blocks.
      const directUrl =
        /^https?:\/\/v\.redd\.it\//i.test(pSrc) ? pSrc :
        /^https?:\/\/(v\.redd\.it|([^/]+\.)?redgifs\.com)\//i.test(href) ? href :
        absUrl(post.getAttribute("permalink"));
      return {
        url: directUrl,
        asGif: type === "gif" || pGif || isGifUrl(href) || Boolean(post.querySelector(".gif-badge, [data-testid='gif-badge']"))
      };
    };

    const action = post.shadowRoot ? findActionRow(post.shadowRoot) : null;
    if (post.shadowRoot && action) {
      if (!post.shadowRoot.querySelector("style[data-gmh]")) {
        post.shadowRoot.appendChild(el("style", { textContent: SHADOW_CSS }));
        post.shadowRoot.lastElementChild?.setAttribute("data-gmh", "1");
      }
      const btn = createDownloadButton({ site: "reddit", label: "Save", extraClass: "gmh-reddit-btn", getMediaInfo });
      copyPillStyle(btn, action.refBtn);
      action.row.appendChild(btn);
    } else {
      attachOverlay(post.querySelector('[slot="post-media-container"], shreddit-aspect-ratio') ?? post, { site: "reddit", getMediaInfo });
    }
  }

  for (const thing of document.querySelectorAll(`.thing.link:not([${MARKER}])`)) {
    const dataUrl = thing.getAttribute("data-url") ?? "";
    const hasVideo = Boolean(thing.querySelector(".reddit-video-player-root, video, .expando-button.video"));
    const list = hasVideo || dataUrl.includes("v.redd.it") || isGifUrl(dataUrl) ? thing.querySelector("ul.flat-list.buttons") : null;
    if (!list) continue;

    thing.setAttribute(MARKER, "1");
    list.appendChild(
      el("li", undefined, createDownloadButton({
        site: "reddit",
        inline: true,
        label: "Save",
        getMediaInfo: () => ({
          url: absUrl(thing.getAttribute("data-permalink")),
          asGif: isGifUrl(dataUrl) || Boolean(thing.querySelector(".gif-badge, [data-is-gif='true']"))
        })
      }))
    );
  }
});
