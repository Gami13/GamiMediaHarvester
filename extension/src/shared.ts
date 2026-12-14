export type Site = "twitter" | "reddit" | "instagram";

export interface Settings {
  serverUrl: string;
  apiKey: string;
  saveSubfolder: string;
}

export interface MediaItem {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: string | number;
  cached?: boolean;
  asGif?: boolean;
  site?: string;
  title?: string;
  sourceUrl?: string;
  downloadUrl: string;
  createdAt?: string;
}

export interface HealthData {
  status: string;
  version: string;
  ytDlpVersion: string;
  ffmpegVersion: string;
  cacheItems: string | number;
  authRequired: boolean;
  cookiesConfigured: boolean;
}

export interface DownloadResult {
  filename: string;
  cached: boolean;
  asGif: boolean;
  sizeBytes: number;
}

export interface MessageMap {
  GMH_SETTINGS: { req: undefined; res: Settings };
  GMH_HEALTH: { req: undefined; res: HealthData };
  GMH_LIST_CACHE: { req: undefined; res: { items?: MediaItem[] } };
  GMH_REDOWNLOAD: { req: MediaItem; res: void };
  GMH_DOWNLOAD: { req: { url: string; asGif: boolean; site: Site }; res: DownloadResult };
}

export type MsgResult<T> = { ok: true; data: T } | { ok: false; error: string };

export const DEFAULT_SETTINGS: Settings = {
  serverUrl: "http://127.0.0.1:8080",
  apiKey: "",
  saveSubfolder: "GamiMediaHarvester"
};

export function formatSize(bytes?: string | number): string {
  const n = Number(bytes || 0);
  if (n <= 0) return "";
  return n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
}

export function sendMessage<K extends keyof MessageMap>(
  type: K,
  ...args: MessageMap[K]["req"] extends undefined ? [] : [payload: MessageMap[K]["req"]]
): Promise<MsgResult<MessageMap[K]["res"]>> {
  return new Promise((resolve) =>
    chrome.runtime.sendMessage({ type, payload: args[0] }, (res: MsgResult<MessageMap[K]["res"]> | undefined) =>
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message ?? "Runtime error" } : res ?? { ok: false, error: "No response" })
    )
  );
}
