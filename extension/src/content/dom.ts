import { formatSize, sendMessage, type Site } from "../shared";

export const MARKER = "data-gmh-injected";
export const cleanUrl = (u: string): string => u.split("?")[0] ?? u;

const ICONS = {
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  spinner: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  error: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`
} as const;

export interface ButtonOpts {
  site: Site;
  getMediaInfo: () => { url: string | null; asGif: boolean };
  inline?: boolean;
  extraClass?: string;
}

export function showToast(message: string, kind: "info" | "success" | "error" = "info", durationMs = 3500): void {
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
    if (!container?.childElementCount) container?.remove();
  }, durationMs);
}

export function hasGifBadge(root: ParentNode | null): boolean {
  if (!root) return false;
  for (const el of root.querySelectorAll("span, div")) {
    if (!el.childElementCount && el.textContent?.trim() === "GIF") return true;
  }
  return false;
}

function setBtnState(btn: HTMLButtonElement, state: "" | "loading" | "success" | "error", icon: keyof typeof ICONS, html: string): void {
  btn.classList.remove("gmh-btn--loading", "gmh-btn--success", "gmh-btn--error");
  if (state) btn.classList.add(`gmh-btn--${state}`);
  btn.innerHTML = `${ICONS[icon]}${html}`;
}

export function createDownloadButton({ site, getMediaInfo, inline = false, extraClass = "" }: ButtonOpts): HTMLButtonElement {
  const btn = Object.assign(document.createElement("button"), {
    type: "button",
    className: `gmh-btn ${inline ? "gmh-btn--inline" : ""} ${extraClass}`.trim()
  });

  const renderIdle = (asGif: boolean) => {
    btn.classList.toggle("gmh-btn--gif", asGif);
    btn.title = asGif ? "Download as GIF (GamiMediaHarvester)" : "Download Video (Shift+Click to save as GIF)";
    setBtnState(btn, "", "download", asGif ? `<span class="gmh-badge">GIF</span>` : `<span>Save</span>`);
  };

  renderIdle(getMediaInfo().asGif);

  btn.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();

    const info = getMediaInfo();
    if (!info.url) return showToast("Could not detect post URL for this media.", "error");

    const asGif = info.asGif || event.shiftKey;
    setBtnState(btn, "loading", "spinner", `<span>${asGif ? "GIF…" : "Saving…"}</span>`);

    const res = await sendMessage("GMH_DOWNLOAD", { url: info.url, asGif, site });
    if (!res.ok) {
      setBtnState(btn, "error", "error", `<span>Error</span>`);
      showToast(res.error, "error", 5000);
      setTimeout(() => renderIdle(info.asGif), 2600);
      return;
    }

    const d = res.data;
    setBtnState(btn, "success", "check", `<span>${d.cached ? "Cached" : "Saved"}</span>`);
    const size = formatSize(d.sizeBytes);
    showToast(`${d.asGif ? "GIF" : "Video"} saved${d.cached ? " (from server cache)" : ""}: ${d.filename}${size ? ` (${size})` : ""}`, "success");
    setTimeout(() => renderIdle(info.asGif), 2200);
  });

  return btn;
}

export function attachOverlay(host: Element, opts: ButtonOpts): void {
  host.classList.add("gmh-overlay-anchor");
  host.appendChild(createDownloadButton({ ...opts, extraClass: "gmh-overlay-btn" }));
}

export function observeDOM(scanFn: () => void): MutationObserver {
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
