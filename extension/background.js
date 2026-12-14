const DEFAULT_SETTINGS = {
  serverUrl: "http://127.0.0.1:8080",
  apiKey: "",
  saveSubfolder: "GamiMediaHarvester"
};

const SERVICE_PREFIX = "/harvester.v1.HarvesterService";

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return {
    serverUrl: (stored.serverUrl || DEFAULT_SETTINGS.serverUrl).replace(/\/+$/, ""),
    apiKey: (stored.apiKey || "").trim(),
    saveSubfolder: (stored.saveSubfolder || "").trim().replace(/^\/+|\/+$/g, "")
  };
}

async function callConnectRPC(procedure, body = {}) {
  const { serverUrl, apiKey } = await getSettings();
  const headers = {
    "Content-Type": "application/json"
  };
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  let resp;
  try {
    resp = await fetch(`${serverUrl}${SERVICE_PREFIX}/${procedure}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error(`Cannot reach GamiMediaHarvester server at ${serverUrl}. Is it running?`);
  }

  let data;
  try {
    data = await resp.json();
  } catch {
    throw new Error(`Server returned HTTP ${resp.status}`);
  }

  if (!resp.ok) {
    throw new Error(data.message || data.error || `Server error (HTTP ${resp.status})`);
  }

  return data;
}

async function triggerBrowserDownload(item) {
  const { serverUrl, apiKey, saveSubfolder } = await getSettings();
  const fileUrl = new URL(item.downloadUrl, serverUrl);
  if (apiKey) {
    fileUrl.searchParams.set("api_key", apiKey);
  }

  const targetFilename = saveSubfolder
    ? `${saveSubfolder}/${item.filename}`
    : item.filename;

  await chrome.downloads.download({
    url: fileUrl.toString(),
    filename: targetFilename,
    saveAs: false
  });
}

async function handleDownloadRequest(payload) {
  const data = await callConnectRPC("DownloadMedia", {
    url: payload.url,
    asGif: Boolean(payload.asGif),
    site: payload.site || ""
  });

  const item = data.item;
  if (!item || !item.downloadUrl) {
    throw new Error("Server returned an empty media item.");
  }

  await triggerBrowserDownload(item);

  return {
    ok: true,
    filename: item.filename,
    cached: Boolean(item.cached),
    asGif: Boolean(item.asGif),
    sizeBytes: Number(item.sizeBytes || 0)
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "GMH_DOWNLOAD") {
    handleDownloadRequest(message.payload)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (message.type === "GMH_HEALTH") {
    callConnectRPC("Health", {})
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (message.type === "GMH_LIST_CACHE") {
    callConnectRPC("ListCache", { limit: 15 })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (message.type === "GMH_REDOWNLOAD") {
    triggerBrowserDownload(message.payload)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  return false;
});
