// Files of the 3D fetched before anyone needs them, at low priority, and kept in memory until then
// (not in the HTTP cache: it may be off, or full). The bytes only: decoding, parsing and the GPU
// come later, when whoever needs a file takes it.

const kept = new Map<string, Promise<Blob>>();

async function get(url: string, priority: RequestPriority): Promise<Blob> {
  const response = await fetch(url, { priority });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.blob();
}

/** starts the download; settles when it is in, or has failed (take() then tries again) */
export function preload(url: string): Promise<unknown> {
  let file = kept.get(url);
  if (!file) {
    file = get(url, "low");
    kept.set(url, file);
  }
  return file.catch(() => undefined);
}

/** the file: preloaded, on its way, or fetched now. A preload that failed gets a second chance */
export function take(url: string): Promise<Blob> {
  const file = kept.get(url);
  kept.delete(url);
  return file ? file.catch(() => get(url, "auto")) : get(url, "auto");
}
