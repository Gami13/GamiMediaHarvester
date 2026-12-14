import { el, formatSize, sendMessage, type Site } from "../shared";

export const MARKER = "data-gmh-injected";
export const cleanUrl = (u: string): string => u.split("?")[0] ?? u;
export interface ButtonOpts { site: Site; getMediaInfo: () => { url: string | null; asGif: boolean }; inline?: boolean; label?: string; extraClass?: string; }

const ICONS = {
  download: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 16l-5.7-5.7 1.41-1.41L11 12.17V2.59h2v9.58l3.29-3.28 1.41 1.41L12 16zM21 14v3.5c0 1.93-1.57 3.5-3.5 3.5h-11C4.57 21 3 19.43 3 17.5V14h2v3.5c0 .83.67 1.5 1.5 1.5h11c.83 0 1.5-.67 1.5-1.5V14h2z"/></svg>`,
  spinner: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9.64 18.952l-5.55-4.861 1.317-1.504 3.951 3.459 8.459-10.948L19.4 6.32 9.64 18.952z"/></svg>`,
  error: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>`
} as const;

export function showToast(message: string, kind: "info" | "success" | "error" = "info", site: Site = "twitter", durationMs = 3200): void {
  const container = document.getElementById("gmh-toast-container") ?? document.body.appendChild(el("div", { id: "gmh-toast-container" }));
  container.dataset.site = site;
  const icon = el("span", { className: "gmh-toast__icon", innerHTML: ICONS[kind === "error" ? "error" : kind === "success" ? "check" : "download"] });
  const toast = container.appendChild(el("div", { className: `gmh-toast gmh-toast--${site} gmh-toast--${kind}` }, icon, el("span", { textContent: message })));
  setTimeout(() => {
    toast.classList.add("gmh-toast--out");
    setTimeout(() => {
      toast.remove();
      if (!container.childElementCount) container.remove();
    }, 180);
  }, durationMs);
}

export const hasGifBadge = (root: ParentNode | null): boolean =>
  Boolean(root && [...root.querySelectorAll("span, div")].some((n) => !n.childElementCount && n.textContent?.trim() === "GIF"));

function setBtnState(btn: HTMLButtonElement, state: "" | "loading" | "success" | "error", icon: keyof typeof ICONS, html: string): void {
  btn.classList.remove("gmh-btn--loading", "gmh-btn--success", "gmh-btn--error");
  if (state) btn.classList.add(`gmh-btn--${state}`);
  btn.innerHTML = `${ICONS[icon]}${html}`;
}

export function createDownloadButton({ site, getMediaInfo, inline = false, label = "", extraClass = "" }: ButtonOpts): HTMLButtonElement {
  const btn = el("button", { type: "button", className: `gmh-btn ${inline ? "gmh-btn--inline" : ""} ${extraClass}`.trim() });
  const renderIdle = (asGif: boolean) => {
    btn.classList.toggle("gmh-btn--gif", asGif);
    btn.title = asGif ? "Download as GIF (GamiMediaHarvester)" : "Download Video (Shift+Click to save as GIF)";
    setBtnState(btn, "", "download", asGif ? `<span class="gmh-badge">GIF</span>` : label ? `<span>${label}</span>` : "");
  };

  renderIdle(getMediaInfo().asGif);
  btn.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    const info = getMediaInfo();
    if (!info.url) return showToast("Could not detect post URL.", "error", site);

    const asGif = info.asGif || event.shiftKey;
    setBtnState(btn, "loading", "spinner", "");

    const res = await sendMessage("GMH_DOWNLOAD", { url: info.url, asGif, site });
    if (res.ok) {
      const { cached, asGif: isGif, sizeBytes } = res.data;
      const size = formatSize(sizeBytes);
      setBtnState(btn, "success", "check", "");
      showToast(`Saved ${isGif ? "GIF" : "video"}${cached ? " (cached)" : ""}${size ? ` · ${size}` : ""}`, "success", site);
    } else {
      setBtnState(btn, "error", "error", "");
      showToast(res.error, "error", site, 5000);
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
