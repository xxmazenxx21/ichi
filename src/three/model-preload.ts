// The GLB starts downloading as soon as the GPU tier has picked it — in
// parallel with the 3D chunk, not after it (no waterfall). The loader in
// hero/hero-model.tsx takes these bytes instead of fetching again: the file is
// downloaded once.
//
// Plain fetch + a stream reader, so progress is known before any 3D code runs;
// whoever subscribes later gets the bytes so far at once.

type Progress = (loaded: number, total: number) => void;

type ModelPreload = {
  bytes: Promise<ArrayBuffer>;
  subscribe: (onProgress: Progress) => () => void;
};

const preloads = new Map<string, ModelPreload>();

async function download(url: string, report: Progress): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    report(buffer.byteLength, buffer.byteLength);
    return buffer;
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.byteLength;
    report(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out.buffer;
}

/** start downloading `url` (once) */
export function preloadModel(url: string): void {
  if (preloads.has(url)) return;
  const listeners = new Set<Progress>();
  let last: [number, number] = [0, 0];
  const bytes = download(url, (loaded, total) => {
    last = [loaded, total];
    for (const listener of listeners) listener(loaded, total);
  });
  // a failed preload is not fatal here: the loader fetches again itself
  bytes.catch(() => preloads.delete(url));
  preloads.set(url, {
    bytes,
    subscribe(onProgress) {
      listeners.add(onProgress);
      if (last[0] > 0) onProgress(...last);
      return () => listeners.delete(onProgress);
    },
  });
}

/** the preload for `url`, handed over once (the bytes are not kept twice) */
export function takeModelPreload(url: string): ModelPreload | undefined {
  const preload = preloads.get(url);
  preloads.delete(url);
  return preload;
}
