import type {
  DownloadMediaRequestJson,
  DownloadMediaResponseJson,
  HealthResponseJson,
  ListCacheResponseJson,
  MediaItemJson,
  SyncCookiesResponseJson
} from "./gen/harvester/v1/harvester_pb";
import { DEFAULT_SETTINGS, type DownloadResult, type MessageMap, type Settings } from "./shared";

const SERVICE_PREFIX = "/harvester.v1.HarvesterService";
const COOKIE_DOMAINS = ["x.com", "twitter.com", "reddit.com", "instagram.com"];
const COOKIE_SYNC_TTL_MS = 6 * 60 * 60 * 1000;
const SITE_PATTERNS = [
  "https://twitter.com/*", "https://x.com/*", "https://mobile.twitter.com/*", "https://mobile.x.com/*",
  "https://www.reddit.com/*", "https://reddit.com/*", "https://old.reddit.com/*",
  "https://www.instagram.com/*", "https://instagram.com/*"
];
const MENUS: [string, string][] = [
  ["gmh-save", "Save with GamiMediaHarvester"],
  ["gmh-save-gif", "Save as GIF (GamiMediaHarvester)"]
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
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(apiKey && { Authorization: `Bearer ${apiKey}` }) };
  const resp = await fetch(`${serverUrl}${SERVICE_PREFIX}/${procedure}`, { method: "POST", headers, body: JSON.stringify(body) }).catch(() => {
    throw new Error(`Cannot reach GamiMediaHarvester server at ${serverUrl}. Is it running?`);
  });
  const data = (await resp.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
  if (!resp.ok || !data) throw new Error(data?.message || data?.error || `Server error (HTTP ${resp.status})`);
  return data;
}

async function exportNetscapeCookies(): Promise<string> {
  const lists = await Promise.all(COOKIE_DOMAINS.map((domain) => chrome.cookies.getAll({ domain })));
  const seen = new Set<string>();
  const lines = ["# Netscape HTTP Cookie File"];
  for (const c of lists.flat()) {
    const key = `${c.domain}|${c.path}|${c.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const domain = c.hostOnly ? c.domain : c.domain.startsWith(".") ? c.domain : `.${c.domain}`;
    const sub = domain.startsWith(".") ? "TRUE" : "FALSE";
    const exp = c.expirationDate ? Math.floor(c.expirationDate) : 0;
    lines.push([domain, sub, c.path, c.secure ? "TRUE" : "FALSE", exp, c.name, c.value].join("\t"));
  }
  return lines.join("\n");
}

async function syncCookies(force = false): Promise<SyncCookiesResponseJson> {
  if (!force) {
    const { lastCookieSync = 0 } = (await chrome.storage.local.get("lastCookieSync")) as { lastCookieSync?: number };
    if (Date.now() - lastCookieSync < COOKIE_SYNC_TTL_MS) return { cookieCount: 0 };
  }
  const netscapeCookies = await exportNetscapeCookies();
  const res = await callRPC<SyncCookiesResponseJson>("SyncCookies", { netscapeCookies });
  await chrome.storage.local.set({ lastCookieSync: Date.now() });
  return res;
}

async function triggerDownload(item: MediaItemJson): Promise<void> {
  if (!item.downloadUrl || !item.filename) throw new Error("Server returned an incomplete media item.");
  const { serverUrl, apiKey, saveSubfolder } = await getSettings();
  const url = new URL(item.downloadUrl, serverUrl);
  if (apiKey) url.searchParams.set("api_key", apiKey);
  await chrome.downloads.download({ url: url.toString(), filename: saveSubfolder ? `${saveSubfolder}/${item.filename}` : item.filename, saveAs: false });
}

async function downloadMedia(req: DownloadMediaRequestJson): Promise<DownloadResult> {
  await syncCookies(false).catch(() => undefined);
  let resp: DownloadMediaResponseJson;
  try {
    resp = await callRPC<DownloadMediaResponseJson>("DownloadMedia", req as Record<string, unknown>);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/auth|cookie|login|sign in/i.test(msg)) throw err;
    await syncCookies(true);
    resp = await callRPC<DownloadMediaResponseJson>("DownloadMedia", req as Record<string, unknown>);
  }
  const { item } = resp;
  if (!item?.downloadUrl || !item.filename) throw new Error("Server returned an empty media item.");
  await triggerDownload(item);
  return { filename: item.filename, cached: Boolean(item.cached), asGif: Boolean(item.asGif), sizeBytes: Number(item.sizeBytes || 0) };
}

const HANDLERS: { [K in keyof MessageMap]: (payload: MessageMap[K]["req"]) => Promise<MessageMap[K]["res"]> } = {
  GMH_SETTINGS: getSettings,
  GMH_HEALTH: () => callRPC<HealthResponseJson>("Health"),
  GMH_LIST_CACHE: () => callRPC<ListCacheResponseJson>("ListCache", { limit: 15 }),
  GMH_REDOWNLOAD: triggerDownload,
  GMH_SYNC_COOKIES: () => syncCookies(true),
  GMH_DOWNLOAD: (p) => downloadMedia({ url: p.url, asGif: p.asGif, site: p.site ?? "" })
};

chrome.runtime.onMessage.addListener((msg: { type?: keyof MessageMap; payload?: unknown }, _sender, sendResponse) => {
  const fn = msg?.type ? HANDLERS[msg.type] : undefined;
  if (!fn) return false;
  Promise.resolve((fn as (p: unknown) => Promise<unknown>)(msg.payload))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  return true;
});

chrome.runtime.onInstalled.addListener(() =>
  chrome.contextMenus.removeAll(() =>
    MENUS.forEach(([id, title]) =>
      chrome.contextMenus.create({ id, title, contexts: ["page", "link", "video", "image"], documentUrlPatterns: SITE_PATTERNS })
    )
  )
);

chrome.contextMenus.onClicked.addListener(({ menuItemId, linkUrl, pageUrl }) => {
  const url = linkUrl || pageUrl;
  if (!url || (menuItemId !== "gmh-save" && menuItemId !== "gmh-save-gif")) return;
  void downloadMedia({ url, asGif: menuItemId === "gmh-save-gif" }).catch((err) =>
    console.error("[GamiMediaHarvester] context menu download failed:", err)
  );
});
