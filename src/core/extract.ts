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

/** 场景切换检测：seek 逐点采样（老浏览器兜底，或视频不支持逐帧回调时） */
async function detectScenesSeek(
  video: HTMLVideoElement,
  step: number,
  threshold: number,
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<number[]> {
  const duration = video.duration;
  const total = Math.max(1, Math.floor(duration / step));
  const probe = document.createElement('canvas');
  probe.width = 64;
  probe.height = 36;
  const ctx = probe.getContext('2d', { willReadFrequently: true })!;

  const samples: { t: number; data: Uint8ClampedArray }[] = [];
  for (let i = 0; i < total; i++) {
    if (signal?.aborted) return [];
    const t = i * step;
    await seekTo(video, t);
    ctx.drawImage(video, 0, 0, 64, 36);
    samples.push({ t, data: new Uint8ClampedArray(ctx.getImageData(0, 0, 64, 36).data) });
    if (i % 4 === 0) {
      onProgress({ done: i, total, phase: 'scan' });
      await yieldToUi();
    }
  }
  return scenesFromSamples(samples, threshold);
}

/** 播放式扫描：按 8 倍速播放，用 requestVideoFrameCallback 边播边采样，比逐点 seek 快数倍 */
async function detectScenesPlayback(
  video: HTMLVideoElement,
  step: number,
  threshold: number,
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<number[]> {
  const duration = video.duration;
  const probe = document.createElement('canvas');
  probe.width = 64;
  probe.height = 36;
  const ctx = probe.getContext('2d', { willReadFrequently: true })!;
  const samples: { t: number; data: Uint8ClampedArray }[] = [];
  const total = Math.max(1, Math.floor(duration / step));
  const prevTime = video.currentTime;
  const prevRate = video.playbackRate;

  video.muted = true;
  await new Promise<void>((resolve) => {
    let done = false;
    let lastSample = -1;
    const finish = () => {
      if (done) return;
      done = true;
      video.pause();
      resolve();
    };
    const onFrame = () => {
      if (signal?.aborted) {
        finish();
        return;
      }
      const t = video.currentTime;
      if (lastSample < 0 || t - lastSample >= step * 0.9) {
        ctx.drawImage(video, 0, 0, 64, 36);
        samples.push({ t, data: new Uint8ClampedArray(ctx.getImageData(0, 0, 64, 36).data) });
        lastSample = t;
        if (samples.length % 8 === 0) {
          onProgress({ done: Math.min(samples.length, total), total, phase: 'scan' });
        }
      }
      if (t >= duration - 0.06) {
        finish();
        return;
      }
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
    video.playbackRate = 8;
    video.play().catch(finish);
    // 兜底：解码跟不上 8 倍速时也不会卡死
    setTimeout(finish, (duration / 4) * 1000 + 8000);
  });
  video.playbackRate = prevRate;
  try {
    await seekTo(video, prevTime);
  } catch {
    /* 恢复失败不影响后续抽帧 */
  }
  return scenesFromSamples(samples, threshold);
}

/** 对采样序列做亮度/色差对比，找局部峰值作为场景切换点 */
function scenesFromSamples(samples: { t: number; data: Uint8ClampedArray }[], threshold: number): number[] {
  const diffs: number[] = [];
  const px = 64 * 36;
  for (let i = 0; i < samples.length; i++) {
    const cur = samples[i].data;
    if (i === 0) {
      diffs.push(0);
      continue;
    }
    const prev = samples[i - 1].data;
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
  }

  const scenes: number[] = [0];
  for (let i = 2; i < diffs.length - 2; i++) {
    const v = diffs[i];
    if (v < threshold) continue;
    if (v >= diffs[i - 1] && v >= diffs[i + 1] && v >= diffs[i - 2] && v >= diffs[i + 2]) {
      const t = samples[i].t;
      if (t - scenes[scenes.length - 1] > 0.6) scenes.push(t);
    }
  }
  return scenes;
}

/** 场景切换检测入口：能用逐帧回调就边播边采，否则退回逐点 seek */
async function detectScenes(
  video: HTMLVideoElement,
  threshold: number,
  onProgress: (p: Progress) => void,
  signal?: AbortSignal,
): Promise<number[]> {
  const duration = video.duration;
  // 长视频放大步长，把采样点控制在 600 个以内
  const step = duration > 150 ? duration / 600 : 0.25;
  if (typeof video.requestVideoFrameCallback === 'function' && duration > 1) {
    return detectScenesPlayback(video, step, threshold, onProgress, signal);
  }
  return detectScenesSeek(video, step, threshold, onProgress, signal);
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
