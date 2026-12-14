import type { DownloadMediaRequestJson, DownloadMediaResponseJson, HealthResponseJson, ListCacheResponseJson, MediaItemJson } from "./gen/harvester/v1/harvester_pb";
import { DEFAULT_SETTINGS, type DownloadResult, type MessageMap, type Settings } from "./shared";

const SERVICE_PREFIX = "/harvester.v1.HarvesterService";
const SITE_PATTERNS = [
  "https://twitter.com/*",
  "https://x.com/*",
  "https://mobile.twitter.com/*",
  "https://mobile.x.com/*",
  "https://www.reddit.com/*",
  "https://reddit.com/*",
  "https://old.reddit.com/*",
  "https://www.instagram.com/*",
  "https://instagram.com/*"
];

async function getSettings(): Promise<Settings> {
  const s = (await chrome.storage.sync.get(DEFAULT_SETTINGS)) as Settings;
  return {
    serverUrl: (s.serverUrl || DEFAULT_SETTINGS.serverUrl).replace(/\/+$/, ""),
    apiKey: (s.apiKey || "").trim(),
    saveSubfolder: (s.saveSubfolder || "").trim().replace(/^\/+|\/+$/g, "")
  };
}

async function callRPC<T>(procedure: string, body: Record<string, unknown> = {}): Promise<T> {
  const { serverUrl, apiKey } = await getSettings();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  let resp: Response;
  try {
    resp = await fetch(`${serverUrl}${SERVICE_PREFIX}/${procedure}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error(`Cannot reach GamiMediaHarvester server at ${serverUrl}. Is it running?`);
  }

  const data = (await resp.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
  if (!resp.ok || !data) throw new Error(data?.message || data?.error || `Server error (HTTP ${resp.status})`);
  return data;
}

async function triggerDownload(item: MediaItemJson): Promise<void> {
  if (!item.downloadUrl || !item.filename) throw new Error("Server returned an incomplete media item.");
  const { serverUrl, apiKey, saveSubfolder } = await getSettings();
  const url = new URL(item.downloadUrl, serverUrl);
  if (apiKey) url.searchParams.set("api_key", apiKey);

  await chrome.downloads.download({
    url: url.toString(),
    filename: saveSubfolder ? `${saveSubfolder}/${item.filename}` : item.filename,
    saveAs: false
  });
}

async function downloadMedia(req: DownloadMediaRequestJson): Promise<DownloadResult> {
  const { item } = await callRPC<DownloadMediaResponseJson>("DownloadMedia", req as Record<string, unknown>);
  if (!item?.downloadUrl || !item.filename) throw new Error("Server returned an empty media item.");
  await triggerDownload(item);
  return {
    filename: item.filename,
    cached: Boolean(item.cached),
    asGif: Boolean(item.asGif),
    sizeBytes: Number(item.sizeBytes || 0)
  };
}

const HANDLERS: { [K in keyof MessageMap]: (payload: MessageMap[K]["req"]) => Promise<MessageMap[K]["res"]> } = {
  GMH_SETTINGS: () => getSettings(),
  GMH_HEALTH: () => callRPC<HealthResponseJson>("Health"),
  GMH_LIST_CACHE: () => callRPC<ListCacheResponseJson>("ListCache", { limit: 15 }),
  GMH_REDOWNLOAD: (item) => triggerDownload(item),
  GMH_DOWNLOAD: (payload) => downloadMedia({ url: payload.url, asGif: payload.asGif, site: payload.site ?? "" })
};

chrome.runtime.onMessage.addListener((msg: { type?: keyof MessageMap; payload?: unknown }, _sender, sendResponse) => {
  const fn = msg?.type ? HANDLERS[msg.type] : undefined;
  if (!fn) return false;
  Promise.resolve((fn as (p: unknown) => Promise<unknown>)(msg.payload))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "gmh-save",
      title: "Save with GamiMediaHarvester",
      contexts: ["page", "link", "video", "image"],
      documentUrlPatterns: SITE_PATTERNS
    });
    chrome.contextMenus.create({
      id: "gmh-save-gif",
      title: "Save as GIF (GamiMediaHarvester)",
      contexts: ["page", "link", "video", "image"],
      documentUrlPatterns: SITE_PATTERNS
    });
  });
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== "gmh-save" && info.menuItemId !== "gmh-save-gif") return;
  const targetUrl = info.linkUrl || info.pageUrl;
  if (!targetUrl) return;
  void downloadMedia({ url: targetUrl, asGif: info.menuItemId === "gmh-save-gif" }).catch((err) =>
    console.error("[GamiMediaHarvester] context menu download failed:", err)
  );
});
