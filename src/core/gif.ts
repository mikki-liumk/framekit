import { GIFEncoder, quantize, applyPalette } from 'gifenc';

export interface GifResult {
  blob: Blob;
  frames: number;
  colors: number;
  fps: number;
  /** 是否带透明通道 */
  transparent: boolean;
}

interface Attempt {
  fps: number;
  colors: number;
}

const ATTEMPTS: Attempt[] = [
  { fps: 14, colors: 256 },
  { fps: 12, colors: 192 },
  { fps: 10, colors: 128 },
  { fps: 8, colors: 96 },
  { fps: 6, colors: 64 },
  { fps: 5, colors: 32 },
];

/** 由调用方决定每个时刻的画面怎么取：直接抓帧、按取景框裁切、抠图、描边 */
export type GifFrameRenderer = (time: number, size: number) => Promise<HTMLCanvasElement>;

/** 从锚点帧前后截一段，编码成循环 GIF，并压到体积上限内 */
export async function renderGif(
  size: number,
  duration: number,
  anchor: number,
  maxKB: number,
  render: GifFrameRenderer,
  onProgress?: (done: number, total: number) => void,
): Promise<GifResult> {
  const start = Math.max(0, anchor - duration / 2);
  let best: GifResult | null = null;

  for (const attempt of ATTEMPTS) {
    const frameCount = Math.max(4, Math.round(duration * attempt.fps));
    const gif = GIFEncoder();
    const delay = Math.round(1000 / attempt.fps);
    const scratch = document.createElement('canvas');
    scratch.width = size;
    scratch.height = size;
    const sctx = scratch.getContext('2d', { willReadFrequently: true })!;
    let transparent = false;

    for (let i = 0; i < frameCount; i++) {
      const t = start + i / attempt.fps;
      const frame = await render(t, size);
      sctx.clearRect(0, 0, size, size);
      sctx.drawImage(frame, 0, 0);
      const img = sctx.getImageData(0, 0, size, size);
      const data = img.data;

      // GIF 只有全透明/不透明，先把半透明边缘压成硬边，减少噪点
      for (let p = 3; p < data.length; p += 4) data[p] = data[p] > 96 ? 255 : 0;

      const palette = quantize(data, attempt.colors, { format: 'rgba4444' });
      const index = applyPalette(data, palette, 'rgba4444');
      const tIndex = palette.findIndex((c) => c.length >= 4 && c[3] === 0);
      const useTransparent = tIndex >= 0;
      if (useTransparent) transparent = true;

      gif.writeFrame(index, size, size, {
        palette,
        delay,
        transparent: useTransparent,
        transparentIndex: useTransparent ? tIndex : 0,
      });
      onProgress?.(i + 1, frameCount);
    }
    gif.finish();
    const bytes = gif.bytes();
    const blob = new Blob([bytes as unknown as BlobPart], { type: 'image/gif' });
    const result: GifResult = {
      blob,
      frames: frameCount,
      colors: attempt.colors,
      fps: attempt.fps,
      transparent,
    };
    if (!best || blob.size < best.blob.size) best = result;
    if (blob.size <= maxKB * 1024) return result;
  }

  return best!;
}
