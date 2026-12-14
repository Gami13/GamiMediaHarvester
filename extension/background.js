const DEFAULT_SETTINGS = {
  serverUrl: "http://127.0.0.1:8080",
  apiKey: "",
  saveSubfolder: "GamiMediaHarvester"
};

const SERVICE_PREFIX = "/harvester.v1.HarvesterService";

async function getSettings() {
  const s = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return {
    serverUrl: (s.serverUrl || DEFAULT_SETTINGS.serverUrl).replace(/\/+$/, ""),
    apiKey: (s.apiKey || "").trim(),
    saveSubfolder: (s.saveSubfolder || "").trim().replace(/^\/+|\/+$/g, "")
  };
}

async function callRPC(procedure, body = {}) {
  const { serverUrl, apiKey } = await getSettings();
  const headers = { "Content-Type": "application/json", ...(apiKey && { Authorization: `Bearer ${apiKey}` }) };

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

  const data = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(data?.message || data?.error || `Server error (HTTP ${resp.status})`);
  return data;
}

async function triggerDownload(item) {
  const { serverUrl, apiKey, saveSubfolder } = await getSettings();
  const url = new URL(item.downloadUrl, serverUrl);
  if (apiKey) url.searchParams.set("api_key", apiKey);

  await chrome.downloads.download({
    url: url.toString(),
    filename: saveSubfolder ? `${saveSubfolder}/${item.filename}` : item.filename,
    saveAs: false
  });
}

const HANDLERS = {
  GMH_SETTINGS: () => getSettings(),
  GMH_HEALTH: () => callRPC("Health"),
  GMH_LIST_CACHE: () => callRPC("ListCache", { limit: 15 }),
  GMH_REDOWNLOAD: (item) => triggerDownload(item),
  GMH_DOWNLOAD: async (payload) => {
    const { item } = await callRPC("DownloadMedia", {
      url: payload.url,
      asGif: Boolean(payload.asGif),
      site: payload.site || ""
    });
    if (!item?.downloadUrl) throw new Error("Server returned an empty media item.");
    await triggerDownload(item);
    return {
      filename: item.filename,
      cached: Boolean(item.cached),
      asGif: Boolean(item.asGif),
      sizeBytes: Number(item.sizeBytes || 0)
    };
  }
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const fn = msg?.type && HANDLERS[msg.type];
  if (!fn) return false;
  Promise.resolve(fn(msg.payload))
    .then((data) => sendResponse({ ok: true, data, ...(data && typeof data === "object" ? data : {}) }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true;
});
