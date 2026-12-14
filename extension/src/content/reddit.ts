import { el } from "../shared";
import { MARKER, attachOverlay, cleanUrl, createDownloadButton, observeDOM } from "./dom";

const isGifUrl = (u = ""): boolean => /\.(gifv?)(\?|$)|redgifs\.com|giphy\.com|tenor\.com/i.test(u);
const absUrl = (permalink: string | null): string => (permalink ? new URL(permalink, location.origin).toString() : cleanUrl(location.href));

observeDOM(() => {
  for (const post of document.querySelectorAll(`shreddit-post:not([${MARKER}])`)) {
    const type = (post.getAttribute("post-type") ?? "").toLowerCase();
    const href = post.getAttribute("content-href") ?? "";
    const hasPlayer = Boolean(post.querySelector("shreddit-player, shreddit-player-2, shreddit-async-loader[bundlename*='player'], video"));
    if (type !== "video" && type !== "gif" && !hasPlayer && !href.includes("v.redd.it") && !isGifUrl(href)) continue;

    post.setAttribute(MARKER, "1");
    attachOverlay(post.querySelector('[slot="post-media-container"], shreddit-aspect-ratio') ?? post, {
      site: "reddit",
      getMediaInfo: () => {
        const p = post.querySelector("shreddit-player, shreddit-player-2");
        const pGif = Boolean(p && (p.hasAttribute("gif") || p.getAttribute("is-gif") === "true" || isGifUrl(p.getAttribute("src") ?? "")));
        return {
          url: absUrl(post.getAttribute("permalink")),
          asGif: type === "gif" || pGif || isGifUrl(href) || Boolean(post.querySelector(".gif-badge, [data-testid='gif-badge']"))
        };
      }
    });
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
        getMediaInfo: () => ({
          url: absUrl(thing.getAttribute("data-permalink")),
          asGif: isGifUrl(dataUrl) || Boolean(thing.querySelector(".gif-badge, [data-is-gif='true']"))
        })
      }))
    );
  }
});
