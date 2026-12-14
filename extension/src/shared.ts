import type { HealthResponseJson, ListCacheResponseJson, MediaItemJson, SyncCookiesResponseJson } from "./gen/harvester/v1/harvester_pb";

export type Site = "twitter" | "reddit" | "instagram";
export interface Settings { serverUrl: string; apiKey: string; saveSubfolder: string; }
export interface DownloadResult { filename: string; cached: boolean; asGif: boolean; sizeBytes: number; }
export type MsgResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface MessageMap {
  GMH_SETTINGS: { req: undefined; res: Settings };
  GMH_HEALTH: { req: undefined; res: HealthResponseJson };
  GMH_LIST_CACHE: { req: undefined; res: ListCacheResponseJson };
  GMH_REDOWNLOAD: { req: MediaItemJson; res: void };
  GMH_SYNC_COOKIES: { req: undefined; res: SyncCookiesResponseJson };
  GMH_DOWNLOAD: { req: { url: string; asGif: boolean; site?: Site }; res: DownloadResult };
}

export const DEFAULT_SETTINGS: Settings = { serverUrl: "https://download.gami.ovh", apiKey: "", saveSubfolder: "GamiMediaHarvester" };

export const formatSize = (bytes?: string | number): string => {
  const n = Number(bytes || 0);
  return n <= 0 ? "" : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;
};

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Partial<HTMLElementTagNameMap[K]>,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  if (children.length) node.append(...children);
  return node;
}

export function sendMessage<K extends keyof MessageMap>(
  type: K,
  ...args: MessageMap[K]["req"] extends undefined ? [] : [payload: MessageMap[K]["req"]]
): Promise<MsgResult<MessageMap[K]["res"]>> {
  if (!chrome?.runtime?.id) {
    return Promise.resolve({ ok: false, error: "Extension updated — refresh this tab." });
  }
  return new Promise((resolve) =>
    chrome.runtime.sendMessage({ type, payload: args[0] }, (res: MsgResult<MessageMap[K]["res"]> | undefined) =>
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message ?? "Runtime error" } : res ?? { ok: false, error: "No response" })
    )
  );
}
