import { DEFAULT_SETTINGS, formatSize, sendMessage } from "../shared";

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

function renderEmpty(text: string): void {
  els.list.innerHTML = "";
  els.list.appendChild(Object.assign(document.createElement("li"), { className: "empty", textContent: text }));
}

async function checkHealth(): Promise<boolean> {
  els.pill.className = "pill pill--checking";
  els.pill.textContent = "Checking…";

  const res = await sendMessage("GMH_HEALTH");
  if (!res.ok) {
    els.pill.className = "pill pill--offline";
    els.pill.textContent = "Offline";
    els.detail.textContent = res.error;
    return false;
  }

  const d = res.data;
  els.pill.className = "pill pill--online";
  els.pill.textContent = `v${d.version || "0.1.0"}`;
  els.detail.textContent = `yt-dlp ${d.ytDlpVersion || "?"} • ${d.cacheItems || 0} cached • ${d.cookiesConfigured ? "cookies on" : "no cookies"}`;
  return true;
}

async function loadCache(): Promise<void> {
  const res = await sendMessage("GMH_LIST_CACHE");
  if (!res.ok) return renderEmpty(res.error);

  const items = res.data.items ?? [];
  if (!items.length) return renderEmpty("No cached downloads yet.");

  els.list.innerHTML = "";
  for (const item of items) {
    const li = Object.assign(document.createElement("li"), { className: "cache-item" });
    const meta = Object.assign(document.createElement("div"), { className: "cache-meta" });
    const sub = Object.assign(document.createElement("div"), { className: "cache-sub" });
    sub.append(
      Object.assign(document.createElement("span"), {
        className: `tag ${item.asGif ? "tag--gif" : "tag--video"}`,
        textContent: item.asGif ? "GIF" : "MP4"
      }),
      document.createTextNode(`${item.site || "media"} • ${formatSize(item.sizeBytes)}`)
    );
    meta.append(
      Object.assign(document.createElement("div"), { className: "cache-name", textContent: item.filename ?? item.id ?? "", title: item.filename ?? "" }),
      sub
    );

    const btn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn--ghost", textContent: "Save" });
    btn.addEventListener("click", async () => {
      btn.textContent = "…";
      await sendMessage("GMH_REDOWNLOAD", item);
      btn.textContent = "Done";
      setTimeout(() => (btn.textContent = "Save"), 1200);
    });

    li.append(meta, btn);
    els.list.appendChild(li);
  }
}

async function refresh(): Promise<void> {
  if (await checkHealth()) await loadCache();
}

$("save-btn").addEventListener("click", async () => {
  await chrome.storage.sync.set({
    serverUrl: els.url.value.trim() || DEFAULT_SETTINGS.serverUrl,
    apiKey: els.key.value.trim(),
    saveSubfolder: els.folder.value.trim()
  });
  els.feedback.textContent = "Saved!";
  setTimeout(() => (els.feedback.textContent = ""), 2000);
  await refresh();
});

$("refresh-btn").addEventListener("click", refresh);

void (async () => {
  const res = await sendMessage("GMH_SETTINGS");
  if (res.ok) {
    els.url.value = res.data.serverUrl;
    els.key.value = res.data.apiKey;
    els.folder.value = res.data.saveSubfolder;
  }
  await refresh();
})();
