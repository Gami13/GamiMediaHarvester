const $ = (id) => document.getElementById(id);

const els = {
  pill: $("status-pill"),
  detail: $("status-detail"),
  url: $("server-url"),
  key: $("api-key"),
  folder: $("save-subfolder"),
  feedback: $("save-feedback"),
  list: $("cache-list")
};

const formatSize = (b) => {
  const n = Number(b || 0);
  if (n <= 0) return "";
  return n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
};

const send = (msg) =>
  new Promise((resolve) =>
    chrome.runtime.sendMessage(msg, (r) =>
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : r || { ok: false, error: "No response" })
    )
  );

function renderEmpty(text) {
  els.list.innerHTML = "";
  els.list.appendChild(Object.assign(document.createElement("li"), { className: "empty", textContent: text }));
}

async function checkHealth() {
  els.pill.className = "pill pill--checking";
  els.pill.textContent = "Checking…";

  const res = await send({ type: "GMH_HEALTH" });
  if (!res.ok) {
    els.pill.className = "pill pill--offline";
    els.pill.textContent = "Offline";
    els.detail.textContent = res.error || "Cannot connect to server";
    return false;
  }

  const d = res.data;
  els.pill.className = "pill pill--online";
  els.pill.textContent = `v${d.version || "0.1.0"}`;
  els.detail.textContent = `yt-dlp ${d.ytDlpVersion || "?"} • ${d.cacheItems || 0} cached • ${d.cookiesConfigured ? "cookies on" : "no cookies"}`;
  return true;
}

async function loadCache() {
  const res = await send({ type: "GMH_LIST_CACHE" });
  if (!res.ok) return renderEmpty(res.error || "Could not load cache.");

  const items = res.data?.items || [];
  if (!items.length) return renderEmpty("No cached downloads yet.");

  els.list.innerHTML = "";
  for (const item of items) {
    const li = Object.assign(document.createElement("li"), { className: "cache-item" });
    const meta = Object.assign(document.createElement("div"), { className: "cache-meta" });
    meta.append(
      Object.assign(document.createElement("div"), { className: "cache-name", textContent: item.filename, title: item.filename }),
      Object.assign(document.createElement("div"), { className: "cache-sub" })
    );
    meta.lastChild.append(
      Object.assign(document.createElement("span"), {
        className: `tag ${item.asGif ? "tag--gif" : "tag--video"}`,
        textContent: item.asGif ? "GIF" : "MP4"
      }),
      document.createTextNode(`${item.site || "media"} • ${formatSize(item.sizeBytes)}`)
    );

    const btn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn--ghost", textContent: "Save" });
    btn.addEventListener("click", async () => {
      btn.textContent = "…";
      await send({ type: "GMH_REDOWNLOAD", payload: item });
      btn.textContent = "Done";
      setTimeout(() => (btn.textContent = "Save"), 1200);
    });

    li.append(meta, btn);
    els.list.appendChild(li);
  }
}

async function refresh() {
  if (await checkHealth()) await loadCache();
}

$("save-btn").addEventListener("click", async () => {
  await chrome.storage.sync.set({
    serverUrl: els.url.value.trim() || "http://127.0.0.1:8080",
    apiKey: els.key.value.trim(),
    saveSubfolder: els.folder.value.trim()
  });
  els.feedback.textContent = "Saved!";
  setTimeout(() => (els.feedback.textContent = ""), 2000);
  await refresh();
});

$("refresh-btn").addEventListener("click", refresh);

(async () => {
  const { data: s } = await send({ type: "GMH_SETTINGS" });
  if (s) {
    els.url.value = s.serverUrl;
    els.key.value = s.apiKey;
    els.folder.value = s.saveSubfolder;
  }
  await refresh();
})();
