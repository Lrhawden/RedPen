/// <reference lib="webworker" />
import { detectQr } from "./qr-detect";
import { isBlank, type Pt } from "./scan-analysis";

type Req = { id: number; data: Uint8ClampedArray; w: number; h: number };
export type ScanResult = { id: number; text: string | null; corners: { tl: Pt; tr: Pt; br: Pt; bl: Pt } | null; blank: boolean };

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, data, w, h } = e.data;
  const hit = detectQr(data, w, h);
  const res: ScanResult = { id, text: hit?.text ?? null, corners: hit?.corners ?? null, blank: hit ? false : isBlank(data, w, h) };
  (self as unknown as Worker).postMessage(res);
};
