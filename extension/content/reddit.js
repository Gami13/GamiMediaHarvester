(() => {
  if (!window.GMH) return;

  const MARKER_ATTR = "data-gmh-injected";

  function isGifUrl(url) {
    if (!url) return false;
    const lower = url.toLowerCase();
    return (
      lower.endsWith(".gif") ||
      lower.endsWith(".gifv") ||
      lower.includes(".gif?") ||
      lower.includes("redgifs.com") ||
      lower.includes("giphy.com") ||
      lower.includes("tenor.com")
    );
  }

  function scanShredditPosts() {
    const posts = document.querySelectorAll(`shreddit-post:not([${MARKER_ATTR}])`);
    for (const post of posts) {
      const postType = (post.getAttribute("post-type") || "").toLowerCase();
      const contentHref = post.getAttribute("content-href") || "";
      const hasPlayer = Boolean(
        post.querySelector("shreddit-player, shreddit-player-2, shreddit-async-loader[bundlename*='player'], video")
      );
      const isVideoOrGif =
        postType === "video" ||
        postType === "gif" ||
        hasPlayer ||
        contentHref.includes("v.redd.it") ||
        isGifUrl(contentHref);

      if (!isVideoOrGif) continue;

      post.setAttribute(MARKER_ATTR, "1");

      const getMediaInfo = () => {
        const permalink = post.getAttribute("permalink");
        const url = permalink
          ? new URL(permalink, window.location.origin).toString()
          : window.location.href.split("?")[0];

        const player = post.querySelector("shreddit-player, shreddit-player-2");
        const playerIsGif =
          player &&
          (player.hasAttribute("gif") ||
            player.getAttribute("is-gif") === "true" ||
            (player.getAttribute("src") || "").toLowerCase().includes(".gif"));

        const asGif =
          postType === "gif" ||
          Boolean(playerIsGif) ||
          isGifUrl(contentHref) ||
          Boolean(post.querySelector(".gif-badge, [data-testid='gif-badge']"));

        return { url, asGif };
      };

      const btn = window.GMH.createDownloadButton({
        site: "reddit",
        extraClass: "gmh-overlay-btn",
        getMediaInfo
      });

      // Attach cleanly to the media container or the post itself.
      const mediaSlot =
        post.querySelector('[slot="post-media-container"]') ||
        post.querySelector("shreddit-aspect-ratio") ||
        post;

      mediaSlot.classList.add("gmh-overlay-anchor");
      mediaSlot.appendChild(btn);
    }
  }

  function scanOldRedditPosts() {
    const things = document.querySelectorAll(`.thing.link:not([${MARKER_ATTR}])`);
    for (const thing of things) {
      const dataUrl = thing.getAttribute("data-url") || "";
      const hasVideo = Boolean(
        thing.querySelector(".reddit-video-player-root, video, .expando-button.video")
      );
      const isVideoOrGif =
        hasVideo ||
        dataUrl.includes("v.redd.it") ||
        isGifUrl(dataUrl);

      if (!isVideoOrGif) continue;

      const buttonsList = thing.querySelector("ul.flat-list.buttons");
      if (!buttonsList) continue;

      thing.setAttribute(MARKER_ATTR, "1");

      const btn = window.GMH.createDownloadButton({
        site: "reddit",
        inline: true,
        getMediaInfo: () => {
          const permalink = thing.getAttribute("data-permalink");
          const url = permalink
            ? new URL(permalink, window.location.origin).toString()
            : window.location.href.split("?")[0];
          const asGif =
            isGifUrl(dataUrl) ||
            Boolean(thing.querySelector(".gif-badge, [data-is-gif='true']"));
          return { url, asGif };
        }
      });

      const li = document.createElement("li");
      li.appendChild(btn);
      buttonsList.appendChild(li);
    }
  }

  function scanReddit() {
    scanShredditPosts();
    scanOldRedditPosts();
  }

  window.GMH.observeDOM(scanReddit);
})();
