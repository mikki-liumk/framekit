import { analysisSize, grabFrame, seekTo } from './video';
import { analyze, qualityScore } from './score';
import { dhash } from './dedupe';
import type { ExtractOptions, Frame } from './types';

export interface Progress {
  done: number;
  total: number;
  phase: 'scan' | 'grab';
}

function makeThumb(canvas: HTMLCanvasElement, width = 240): string {
  const scale = width / canvas.width;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = out.getContext('2d')!;
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.72);
}

function yieldToUi(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

/** 场景切换检测：先低分辨率按 4fps 扫一遍，找画面突变点 */
async function detectScenes(
  video: HTMLVideoElement,
  threshold: number,
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<number[]> {
  const duration = video.duration;
  // 长视频放大步长，把采样点控制在 600 个以内，避免逐点 seek 拖到几分钟
  const step = duration > 150 ? duration / 600 : 0.25;
  const total = Math.max(1, Math.floor(duration / step));
  const probe = document.createElement('canvas');
  probe.width = 64;
  probe.height = 36;
  const ctx = probe.getContext('2d', { willReadFrequently: true })!;

  const diffs: number[] = [];
  let prev: Uint8ClampedArray | null = null;
  const px = 64 * 36;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) return [];
    const t = i * step;
    await seekTo(video, t);
    ctx.drawImage(video, 0, 0, 64, 36);
    const { data } = ctx.getImageData(0, 0, 64, 36);
    const cur = new Uint8ClampedArray(data);
    if (prev) {
      // 亮度差 + 色差取较大者：白切黄这类亮度变化小的切换也能抓到
      let graySum = 0;
      let colorSum = 0;
      for (let p = 0; p < cur.length; p += 4) {
        const g1 = 0.299 * cur[p] + 0.587 * cur[p + 1] + 0.114 * cur[p + 2];
        const g2 = 0.299 * prev[p] + 0.587 * prev[p + 1] + 0.114 * prev[p + 2];
        graySum += Math.abs(g1 - g2);
        colorSum +=
          Math.abs(cur[p] - prev[p]) + Math.abs(cur[p + 1] - prev[p + 1]) + Math.abs(cur[p + 2] - prev[p + 2]);
      }
      diffs.push(Math.max(graySum / px / 255, colorSum / px / 765));
    } else {
      diffs.push(0);
    }
    prev = cur;
    if (i % 4 === 0) {
      onProgress({ done: i, total, phase: 'scan' });
      await yieldToUi();
    }
  }

  // 局部峰值 + 阈值
  const scenes: number[] = [0];
  for (let i = 2; i < diffs.length - 2; i++) {
    const v = diffs[i];
    if (v < threshold) continue;
    if (v >= diffs[i - 1] && v >= diffs[i + 1] && v >= diffs[i - 2] && v >= diffs[i + 2]) {
      const t = i * step;
      if (t - scenes[scenes.length - 1] > 0.6) scenes.push(t);
    }
  }
  return scenes;
}

export function planTimes(video: HTMLVideoElement, opts: ExtractOptions, scenes: number[]): number[] {
  const duration = video.duration;
  const times: number[] = [];

  if (opts.strategy === 'interval') {
    const n = Math.max(1, Math.min(400, opts.count));
    const span = duration / (n + 1);
    for (let i = 1; i <= n; i++) times.push(span * i);
  } else if (opts.strategy === 'range') {
    const start = Math.max(0, Math.min(opts.start, duration));
    const end = Math.max(start, Math.min(opts.end, duration));
    const step = 1 / Math.max(0.2, Math.min(30, opts.fps));
    for (let t = start; t < end; t += step) times.push(t);
  } else if (opts.strategy === 'dense') {
    const step = 1 / Math.max(0.5, Math.min(10, opts.fps));
    for (let t = 0; t < duration && times.length < 600; t += step) times.push(t);
  } else {
    times.push(...scenes.map((t) => Math.min(duration - 0.05, t + 0.15)));
  }
  return times;
}

export async function extractFrames(
  video: HTMLVideoElement,
  opts: ExtractOptions,
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<Frame[]> {
  let scenes: number[] = [];
  if (opts.strategy === 'scene') {
    scenes = await detectScenes(video, opts.sceneThreshold, onProgress, signal);
    if (scenes.length === 0) scenes = [0];
  }

  const times = planTimes(video, opts, scenes);
  const size = analysisSize(video.videoWidth, video.videoHeight);
  const frames: Frame[] = [];

  for (let i = 0; i < times.length; i++) {
    if (signal?.aborted) break;
    await seekTo(video, times[i]);
    const canvas = grabFrame(video, size.w, size.h);
    const metrics = analyze(canvas);
    frames.push({
      id: i,
      time: times[i],
      thumb: makeThumb(canvas),
      score: qualityScore(metrics),
      metrics,
      hash: dhash(canvas),
      reasons: [],
      selected: false,
      excluded: false,
      tier: 'alt',
    });
    if (i % 2 === 0 || i === times.length - 1) {
      onProgress({ done: i + 1, total: times.length, phase: 'grab' });
      await yieldToUi();
    }
  }
  return frames;
}
