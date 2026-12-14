import { el, formatSize, sendMessage, type Site } from "../shared";

export const MARKER = "data-gmh-injected";
export const cleanUrl = (u: string): string => u.split("?")[0] ?? u;
export interface ButtonOpts { site: Site; getMediaInfo: () => { url: string | null; asGif: boolean }; inline?: boolean; extraClass?: string; }

const ICONS = {
  download: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16.41l-5.7-5.7 1.41-1.42L11 12.59V2h2v10.59l3.3-3.3 1.41 1.42L12 16.41zM21 15l-.02 3.51c0 1.38-1.12 2.49-2.5 2.49H5.5C4.11 21 3 19.88 3 18.5V15h2v3.5c0 .28.22.5.5.5h12.98c.28 0 .5-.22.5-.5L19 15h2z"/></svg>`,
  spinner: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9.64 18.952l-5.55-4.861 1.317-1.504 3.951 3.459 8.459-10.948L19.4 6.32 9.64 18.952z"/></svg>`,
  error: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>`
} as const;

export function showToast(message: string, kind: "info" | "success" | "error" = "info", durationMs = 3500): void {
  const container = document.getElementById("gmh-toast-container") ?? document.body.appendChild(el("div", { id: "gmh-toast-container" }));
  const toast = container.appendChild(el("div", { className: `gmh-toast gmh-toast--${kind}`, textContent: message }));
  setTimeout(() => {
    toast.remove();
    if (!container.childElementCount) container.remove();
  }, durationMs);
}

export const hasGifBadge = (root: ParentNode | null): boolean =>
  Boolean(root && [...root.querySelectorAll("span, div")].some((n) => !n.childElementCount && n.textContent?.trim() === "GIF"));

function setBtnState(btn: HTMLButtonElement, state: "" | "loading" | "success" | "error", icon: keyof typeof ICONS, html: string): void {
  btn.classList.remove("gmh-btn--loading", "gmh-btn--success", "gmh-btn--error");
  if (state) btn.classList.add(`gmh-btn--${state}`);
  btn.innerHTML = `${ICONS[icon]}${html}`;
}

export function createDownloadButton({ site, getMediaInfo, inline = false, extraClass = "" }: ButtonOpts): HTMLButtonElement {
  const btn = el("button", { type: "button", className: `gmh-btn ${inline ? "gmh-btn--inline" : ""} ${extraClass}`.trim() });
  const renderIdle = (asGif: boolean) => {
    btn.classList.toggle("gmh-btn--gif", asGif);
    btn.title = asGif ? "Download as GIF (GamiMediaHarvester)" : "Download Video (Shift+Click to save as GIF)";
    setBtnState(btn, "", "download", asGif ? `<span class="gmh-badge">GIF</span>` : "");
  };

  renderIdle(getMediaInfo().asGif);
  btn.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const info = getMediaInfo();
    if (!info.url) return showToast("Could not detect post URL for this media.", "error");

    const asGif = info.asGif || event.shiftKey;
    setBtnState(btn, "loading", "spinner", "");

    const res = await sendMessage("GMH_DOWNLOAD", { url: info.url, asGif, site });
    if (res.ok) {
      const { cached, asGif: isGif, filename, sizeBytes } = res.data;
      const size = formatSize(sizeBytes);
      setBtnState(btn, "success", "check", "");
      showToast(`${isGif ? "GIF" : "Video"} saved${cached ? " (from server cache)" : ""}: ${filename}${size ? ` (${size})` : ""}`, "success");
    } else {
      setBtnState(btn, "error", "error", "");
      showToast(res.error, "error", 5000);
    }
    setTimeout(() => renderIdle(info.asGif), res.ok ? 2200 : 2600);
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
