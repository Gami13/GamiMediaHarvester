import { DEFAULT_SETTINGS, el, formatSize, sendMessage } from "../shared";

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const els = {
  pill: $<HTMLSpanElement>("status-pill"),
  detail: $<HTMLParagraphElement>("status-detail"),
  url: $<HTMLInputElement>("server-url"),
  key: $<HTMLInputElement>("api-key"),
  folder: $<HTMLInputElement>("save-subfolder"),
  feedback: $<HTMLSpanElement>("save-feedback"),
  list: $<HTMLUListElement>("cache-list")
};

const renderEmpty = (text: string) => els.list.replaceChildren(el("li", { className: "empty", textContent: text }));

async function checkHealth(): Promise<boolean> {
  Object.assign(els.pill, { className: "pill pill--checking", textContent: "Checking…" });
  const res = await sendMessage("GMH_HEALTH");
  if (!res.ok) {
    Object.assign(els.pill, { className: "pill pill--offline", textContent: "Offline" });
    els.detail.textContent = res.error;
    return false;
  }
  const d = res.data;
  Object.assign(els.pill, { className: "pill pill--online", textContent: `v${d.version || "0.1.0"}` });
  els.detail.textContent = `yt-dlp ${d.ytDlpVersion || "?"} • ${d.cacheItems || 0} cached • ${d.cookiesConfigured ? "cookies on" : "no cookies"}`;
  return true;
}

async function loadCache(): Promise<void> {
  const res = await sendMessage("GMH_LIST_CACHE");
  if (!res.ok) return renderEmpty(res.error);
  const items = res.data.items ?? [];
  if (!items.length) return renderEmpty("No cached downloads yet.");

  els.list.replaceChildren(
    ...items.map((item) => {
      const btn = el("button", { type: "button", className: "btn btn--ghost", textContent: "Save" });
      btn.addEventListener("click", async () => {
        btn.textContent = "…";
        await sendMessage("GMH_REDOWNLOAD", item);
        btn.textContent = "Done";
        setTimeout(() => (btn.textContent = "Save"), 1200);
      });
      return el(
        "li", { className: "cache-item" },
        el(
          "div", { className: "cache-meta" },
          el("div", { className: "cache-name", textContent: item.filename ?? item.id ?? "", title: item.filename ?? "" }),
          el("div", { className: "cache-sub" },
            el("span", { className: `tag ${item.asGif ? "tag--gif" : "tag--video"}`, textContent: item.asGif ? "GIF" : "MP4" }),
            `${item.site || "media"} • ${formatSize(item.sizeBytes)}`
          )
        ),
        btn
      );
    })
  );
}

const refresh = async (): Promise<void> => { if (await checkHealth()) await loadCache(); };

$("save-btn").addEventListener("click", async () => {
  await chrome.storage.sync.set({
    serverUrl: els.url.value.trim() || DEFAULT_SETTINGS.serverUrl,
    apiKey: els.key.value.trim(),
    saveSubfolder: els.folder.value.trim()
  });
  els.feedback.textContent = "Saved!";
  setTimeout(() => (els.feedback.textContent = ""), 2000);
  await sendMessage("GMH_SYNC_COOKIES");
  await refresh();
});
$("refresh-btn").addEventListener("click", refresh);

void sendMessage("GMH_SETTINGS").then((res) => {
  if (res.ok) {
    els.url.value = res.data.serverUrl;
    els.key.value = res.data.apiKey;
    els.folder.value = res.data.saveSubfolder;
  }
  return refresh();
});
