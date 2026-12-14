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
      container = document.createElement("div");
      container.id = "gmh-toast-container";
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `gmh-toast gmh-toast--${kind}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.remove();
      if (container && container.childElementCount === 0) {
        container.remove();
      }
    }, durationMs);
  }

  function formatSize(bytes) {
    if (!bytes || bytes <= 0) return "";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  /**
   * Creates a reusable download button with loading, success, and error states.
   * Holding Shift while clicking forces GIF conversion even for standard videos.
   */
  function createDownloadButton({ site, getMediaInfo, inline = false, extraClass = "" }) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `gmh-btn ${inline ? "gmh-btn--inline" : ""} ${extraClass}`.trim();

    const initialInfo = getMediaInfo();
    const renderIdle = (asGif) => {
      btn.classList.remove("gmh-btn--loading", "gmh-btn--success", "gmh-btn--error");
      btn.classList.toggle("gmh-btn--gif", Boolean(asGif));
      btn.title = asGif
        ? "Download as GIF (GamiMediaHarvester)"
        : "Download Video (Shift+Click to save as GIF)";
      btn.innerHTML = asGif
        ? `${ICONS.download}<span class="gmh-badge">GIF</span>`
        : `${ICONS.download}<span>Save</span>`;
    };

    renderIdle(initialInfo && initialInfo.asGif);

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();

      const info = getMediaInfo();
      if (!info || !info.url) {
        showToast("Could not detect post URL for this media.", "error");
        return;
      }

      const asGif = Boolean(info.asGif || event.shiftKey);
      btn.classList.remove("gmh-btn--success", "gmh-btn--error");
      btn.classList.add("gmh-btn--loading");
      btn.innerHTML = `${ICONS.spinner}<span>${asGif ? "GIF…" : "Saving…"}</span>`;

      chrome.runtime.sendMessage(
        {
          type: "GMH_DOWNLOAD",
          payload: {
            url: info.url,
            asGif,
            site
          }
        },
        (response) => {
          if (chrome.runtime.lastError) {
            btn.classList.remove("gmh-btn--loading");
            btn.classList.add("gmh-btn--error");
            btn.innerHTML = `${ICONS.error}<span>Error</span>`;
            showToast(chrome.runtime.lastError.message, "error", 5000);
            setTimeout(() => renderIdle(info.asGif), 2500);
            return;
          }

          if (!response || !response.ok) {
            btn.classList.remove("gmh-btn--loading");
            btn.classList.add("gmh-btn--error");
            btn.innerHTML = `${ICONS.error}<span>Error</span>`;
            showToast((response && response.error) || "Download failed.", "error", 5500);
            setTimeout(() => renderIdle(info.asGif), 2800);
            return;
          }

          btn.classList.remove("gmh-btn--loading");
          btn.classList.add("gmh-btn--success");
          btn.innerHTML = `${ICONS.check}<span>${response.cached ? "Cached" : "Saved"}</span>`;

          const sizeLabel = formatSize(response.sizeBytes);
          const tag = response.asGif ? "GIF" : "Video";
          const cacheNote = response.cached ? " (from server cache)" : "";
          showToast(
            `${tag} saved${cacheNote}: ${response.filename}${sizeLabel ? ` (${sizeLabel})` : ""}`,
            "success",
            3500
          );

          setTimeout(() => renderIdle(info.asGif), 2200);
        }
      );
    });

    return btn;
  }

  /**
   * Runs scanFn initially and throttles subsequent runs on DOM mutations.
   */
  function observeDOM(scanFn) {
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        try {
          scanFn();
        } catch (err) {
          console.error("[GamiMediaHarvester] scan error:", err);
        }
      });
    };

    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    return observer;
  }

  window.GMH = {
    createDownloadButton,
    observeDOM,
    showToast
  };
})();
