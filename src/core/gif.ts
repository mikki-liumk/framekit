import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import { grabFrame, seekTo } from './video';

export interface GifResult {
  blob: Blob;
  frames: number;
  colors: number;
  fps: number;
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

/** 从锚点帧前后截一段，编码成循环 GIF，并压到体积上限内 */
export async function renderGif(
  video: HTMLVideoElement,
  anchor: number,
  size: number,
  duration: number,
  maxKB: number,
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

    for (let i = 0; i < frameCount; i++) {
      const t = start + (i / attempt.fps);
      await seekTo(video, Math.min(t, video.duration - 0.03));
      const frame = grabFrame(video, size, size);
      sctx.clearRect(0, 0, size, size);
      sctx.drawImage(frame, 0, 0);
      const { data } = sctx.getImageData(0, 0, size, size);
      const palette = quantize(data, attempt.colors, { format: 'rgb565' });
      const index = applyPalette(data, palette, 'rgb565');
      gif.writeFrame(index, size, size, { palette, delay });
      onProgress?.(i + 1, frameCount);
    }
    gif.finish();
    const bytes = gif.bytes();
    const blob = new Blob([bytes as unknown as BlobPart], { type: 'image/gif' });
    const result: GifResult = { blob, frames: frameCount, colors: attempt.colors, fps: attempt.fps };
    if (!best || blob.size < best.blob.size) best = result;
    if (blob.size <= maxKB * 1024) return result;
  }

  return best!;
}

/** 抽一帧做成静态表情（不透明 PNG） */
export function stillFromVideo(video: HTMLVideoElement, time: number, size: number): Promise<HTMLCanvasElement> {
  return seekTo(video, time).then(() => grabFrame(video, size, size));
}
