(() => {
  const { MARKER, cleanUrl, createDownloadButton, attachOverlay, observeDOM } = window.GMH || {};
  if (!observeDOM) return;

  const isGifUrl = (u = "") => /\.(gifv?)(\?|$)|redgifs\.com|giphy\.com|tenor\.com/i.test(u);
  const absUrl = (permalink) => (permalink ? new URL(permalink, location.origin).toString() : cleanUrl(location.href));

  function scanShreddit() {
    for (const post of document.querySelectorAll(`shreddit-post:not([${MARKER}])`)) {
      const type = (post.getAttribute("post-type") || "").toLowerCase();
      const href = post.getAttribute("content-href") || "";
      const hasPlayer = Boolean(post.querySelector("shreddit-player, shreddit-player-2, shreddit-async-loader[bundlename*='player'], video"));
      if (type !== "video" && type !== "gif" && !hasPlayer && !href.includes("v.redd.it") && !isGifUrl(href)) continue;

      post.setAttribute(MARKER, "1");
      const slot = post.querySelector('[slot="post-media-container"], shreddit-aspect-ratio') || post;
      attachOverlay(slot, {
        site: "reddit",
        getMediaInfo: () => {
          const player = post.querySelector("shreddit-player, shreddit-player-2");
          const playerGif = Boolean(
            player && (player.hasAttribute("gif") || player.getAttribute("is-gif") === "true" || isGifUrl(player.getAttribute("src") || ""))
          );
          return {
            url: absUrl(post.getAttribute("permalink")),
            asGif: type === "gif" || playerGif || isGifUrl(href) || Boolean(post.querySelector(".gif-badge, [data-testid='gif-badge']"))
          };
        }
      });
    }
  }

  function scanOldReddit() {
    for (const thing of document.querySelectorAll(`.thing.link:not([${MARKER}])`)) {
      const dataUrl = thing.getAttribute("data-url") || "";
      const hasVideo = Boolean(thing.querySelector(".reddit-video-player-root, video, .expando-button.video"));
      if (!hasVideo && !dataUrl.includes("v.redd.it") && !isGifUrl(dataUrl)) continue;
      const list = thing.querySelector("ul.flat-list.buttons");
      if (!list) continue;

      thing.setAttribute(MARKER, "1");
      const li = document.createElement("li");
      li.appendChild(createDownloadButton({
        site: "reddit",
        inline: true,
        getMediaInfo: () => ({
          url: absUrl(thing.getAttribute("data-permalink")),
          asGif: isGifUrl(dataUrl) || Boolean(thing.querySelector(".gif-badge, [data-is-gif='true']"))
        })
      }));
      list.appendChild(li);
    }
  }

  observeDOM(() => {
    scanShreddit();
    scanOldReddit();
  });
})();
