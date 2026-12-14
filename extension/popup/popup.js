const DEFAULT_SETTINGS = {
  serverUrl: "http://127.0.0.1:8080",
  apiKey: "",
  saveSubfolder: "GamiMediaHarvester"
};

const statusPill = document.getElementById("status-pill");
const statusDetail = document.getElementById("status-detail");
const serverUrlInput = document.getElementById("server-url");
const apiKeyInput = document.getElementById("api-key");
const saveSubfolderInput = document.getElementById("save-subfolder");
const saveBtn = document.getElementById("save-btn");
const saveFeedback = document.getElementById("save-feedback");
const refreshBtn = document.getElementById("refresh-btn");
const cacheList = document.getElementById("cache-list");

function formatSize(bytes) {
  const n = Number(bytes || 0);
  if (n <= 0) return "";
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function sendMessage(msg) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(msg, (resp) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        resolve(resp || { ok: false, error: "No response" });
      }
    });
  });
}

async function checkHealth() {
  statusPill.className = "pill pill--checking";
  statusPill.textContent = "Checking…";

  const res = await sendMessage({ type: "GMH_HEALTH" });
  if (!res.ok) {
    statusPill.className = "pill pill--offline";
    statusPill.textContent = "Offline";
    statusDetail.textContent = res.error || "Cannot connect to server";
    return false;
  }

  const d = res.data;
  statusPill.className = "pill pill--online";
  statusPill.textContent = `v${d.version || "0.1.0"}`;
  const cookiesNote = d.cookiesConfigured ? "cookies on" : "no cookies";
  statusDetail.textContent = `yt-dlp ${d.ytDlpVersion || "?"} • ${d.cacheItems || 0} cached • ${cookiesNote}`;
  return true;
}

async function loadCache() {
  const res = await sendMessage({ type: "GMH_LIST_CACHE" });
  cacheList.innerHTML = "";

  if (!res.ok) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = res.error || "Could not load cache.";
    cacheList.appendChild(li);
    return;
  }

  const items = (res.data && res.data.items) || [];
  if (items.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No cached downloads yet.";
    cacheList.appendChild(li);
    return;
  }

  for (const item of items) {
    const li = document.createElement("li");
    li.className = "cache-item";

    const meta = document.createElement("div");
    meta.className = "cache-meta";

    const name = document.createElement("div");
    name.className = "cache-name";
    name.textContent = item.filename;
    name.title = item.filename;

    const sub = document.createElement("div");
    sub.className = "cache-sub";
    const tag = document.createElement("span");
    tag.className = `tag ${item.asGif ? "tag--gif" : "tag--video"}`;
    tag.textContent = item.asGif ? "GIF" : "MP4";
    sub.appendChild(tag);
    sub.appendChild(document.createTextNode(`${item.site || "media"} • ${formatSize(item.sizeBytes)}`));

    meta.appendChild(name);
    meta.appendChild(sub);

    const dlBtn = document.createElement("button");
    dlBtn.type = "button";
    dlBtn.className = "btn btn--ghost";
    dlBtn.textContent = "Save";
    dlBtn.addEventListener("click", async () => {
      dlBtn.textContent = "…";
      await sendMessage({ type: "GMH_REDOWNLOAD", payload: item });
      dlBtn.textContent = "Done";
      setTimeout(() => (dlBtn.textContent = "Save"), 1200);
    });

    li.appendChild(meta);
    li.appendChild(dlBtn);
    cacheList.appendChild(li);
  }
}

async function init() {
  const settings = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  serverUrlInput.value = settings.serverUrl || DEFAULT_SETTINGS.serverUrl;
  apiKeyInput.value = settings.apiKey || "";
  saveSubfolderInput.value = settings.saveSubfolder || DEFAULT_SETTINGS.saveSubfolder;

  const online = await checkHealth();
  if (online) {
    await loadCache();
  }
}

saveBtn.addEventListener("click", async () => {
  await chrome.storage.sync.set({
    serverUrl: serverUrlInput.value.trim() || DEFAULT_SETTINGS.serverUrl,
    apiKey: apiKeyInput.value.trim(),
    saveSubfolder: saveSubfolderInput.value.trim()
  });
  saveFeedback.textContent = "Saved!";
  setTimeout(() => (saveFeedback.textContent = ""), 2000);

  const online = await checkHealth();
  if (online) {
    await loadCache();
  }
});

refreshBtn.addEventListener("click", async () => {
  await checkHealth();
  await loadCache();
});

init();
