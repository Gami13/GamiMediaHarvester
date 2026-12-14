(() => {
  const ICONS = {
    download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    spinner: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`,
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    error: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`
  };

  function showToast(message, kind = "info", durationMs = 3500) {
    let container = document.getElementById("gmh-toast-container");
    if (!container) {
      container = Object.assign(document.createElement("div"), { id: "gmh-toast-container" });
      document.body.appendChild(container);
    }
    const toast = Object.assign(document.createElement("div"), {
      className: `gmh-toast gmh-toast--${kind}`,
      textContent: message
    });
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
      if (!container.childElementCount) container.remove();
    }, durationMs);
  }

  function formatSize(bytes) {
    if (!bytes || bytes <= 0) return "";
    return bytes < 1048576 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
  }

  function hasGifBadge(root) {
    if (!root) return false;
    for (const el of root.querySelectorAll("span, div")) {
      if (!el.childElementCount && el.textContent?.trim() === "GIF") return true;
    }
    return false;
  }

  function setBtnState(btn, state, icon, html) {
    btn.classList.remove("gmh-btn--loading", "gmh-btn--success", "gmh-btn--error");
    if (state) btn.classList.add(`gmh-btn--${state}`);
    btn.innerHTML = `${ICONS[icon]}${html}`;
  }

  function createDownloadButton({ site, getMediaInfo, inline = false, extraClass = "" }) {
    const btn = Object.assign(document.createElement("button"), {
      type: "button",
      className: `gmh-btn ${inline ? "gmh-btn--inline" : ""} ${extraClass}`.trim()
    });

    const renderIdle = (asGif) => {
      btn.classList.toggle("gmh-btn--gif", Boolean(asGif));
      btn.title = asGif ? "Download as GIF (GamiMediaHarvester)" : "Download Video (Shift+Click to save as GIF)";
      setBtnState(btn, "", "download", asGif ? `<span class="gmh-badge">GIF</span>` : `<span>Save</span>`);
    };

    renderIdle(getMediaInfo()?.asGif);

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      const info = getMediaInfo();
      if (!info?.url) return showToast("Could not detect post URL for this media.", "error");

      const asGif = Boolean(info.asGif || event.shiftKey);
      setBtnState(btn, "loading", "spinner", `<span>${asGif ? "GIF…" : "Saving…"}</span>`);

      chrome.runtime.sendMessage({ type: "GMH_DOWNLOAD", payload: { url: info.url, asGif, site } }, (res) => {
        const err = chrome.runtime.lastError?.message || (!res?.ok && (res?.error || "Download failed."));
        if (err) {
          setBtnState(btn, "error", "error", `<span>Error</span>`);
          showToast(err, "error", 5000);
          return setTimeout(() => renderIdle(info.asGif), 2600);
        }

        setBtnState(btn, "success", "check", `<span>${res.cached ? "Cached" : "Saved"}</span>`);
        const size = formatSize(res.sizeBytes);
        showToast(
          `${res.asGif ? "GIF" : "Video"} saved${res.cached ? " (from server cache)" : ""}: ${res.filename}${size ? ` (${size})` : ""}`,
          "success"
        );
        setTimeout(() => renderIdle(info.asGif), 2200);
      });
    });

    return btn;
  }

  function attachOverlay(host, opts) {
    host.classList.add("gmh-overlay-anchor");
    host.appendChild(createDownloadButton({ ...opts, extraClass: "gmh-overlay-btn" }));
  }

  function observeDOM(scanFn) {
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        try { scanFn(); } catch (err) { console.error("[GamiMediaHarvester]", err); }
      });
    };
    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return observer;
  }

  window.GMH = {
    MARKER: "data-gmh-injected",
    cleanUrl: (u) => u.split("?")[0],
    hasGifBadge,
    createDownloadButton,
    attachOverlay,
    observeDOM,
    showToast
  };
})();
