import { DEFAULT_SETTINGS, type DownloadResult, type HealthData, type MediaItem, type MessageMap, type Settings } from "./shared";

const SERVICE_PREFIX = "/harvester.v1.HarvesterService";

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

async function triggerDownload(item: MediaItem): Promise<void> {
  const { serverUrl, apiKey, saveSubfolder } = await getSettings();
  const url = new URL(item.downloadUrl, serverUrl);
  if (apiKey) url.searchParams.set("api_key", apiKey);

  await chrome.downloads.download({
    url: url.toString(),
    filename: saveSubfolder ? `${saveSubfolder}/${item.filename}` : item.filename,
    saveAs: false
  });
}

const HANDLERS: { [K in keyof MessageMap]: (payload: MessageMap[K]["req"]) => Promise<MessageMap[K]["res"]> } = {
  GMH_SETTINGS: () => getSettings(),
  GMH_HEALTH: () => callRPC<HealthData>("Health"),
  GMH_LIST_CACHE: () => callRPC<{ items?: MediaItem[] }>("ListCache", { limit: 15 }),
  GMH_REDOWNLOAD: (item) => triggerDownload(item),
  GMH_DOWNLOAD: async (payload): Promise<DownloadResult> => {
    const { item } = await callRPC<{ item?: MediaItem }>("DownloadMedia", {
      url: payload.url,
      asGif: payload.asGif,
      site: payload.site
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

chrome.runtime.onMessage.addListener((msg: { type?: keyof MessageMap; payload?: unknown }, _sender, sendResponse) => {
  const fn = msg?.type ? HANDLERS[msg.type] : undefined;
  if (!fn) return false;
  Promise.resolve((fn as (p: unknown) => Promise<unknown>)(msg.payload))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true;
});
