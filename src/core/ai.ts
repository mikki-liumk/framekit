import * as ort from 'onnxruntime-web/webgpu';

/** AI 风格：基于 AnimeGANv2 的 ONNX 模型，浏览器内本地推理，不上传任何图片 */
export type AiStyle = 'animeFace' | 'animeSoft' | 'animeVivid' | 'animeWarm' | 'animeCool' | 'animeFilm';

type Grade = 'warm' | 'cool' | 'film';

interface ModelSpec {
  file: string;
  size: number;
  /** 模型输入布局：NCHW（PyTorch 导出）或 NHWC（TF 导出） */
  layout: 'nchw' | 'nhwc';
  label: string;
  hint: string;
  /** 出片后的调色，不改变模型，只做色彩分级 */
  grade?: Grade;
}

export const AI_MODELS: Record<AiStyle, ModelSpec> = {
  animeFace: {
    file: 'anime-face-512.onnx',
    size: 512,
    layout: 'nchw',
    label: '动漫·头像',
    hint: '人脸细节保留最好，偏日系动画；每帧较慢',
  },
  animeSoft: {
    file: 'anime-soft-512.onnx',
    size: 512,
    layout: 'nchw',
    label: '动漫·柔光',
    hint: '同一模型另一套权重，肤色更柔、对比更淡',
  },
  animeVivid: {
    file: 'anime-vivid-256.onnx',
    size: 256,
    layout: 'nhwc',
    label: '动漫·清新',
    hint: '颜色鲜亮，适合猫狗、食物、风景；每帧快',
  },
  animeWarm: {
    file: 'anime-vivid-256.onnx',
    size: 256,
    layout: 'nhwc',
    label: '动漫·暖阳',
    hint: '清新风格加暖调，像黄昏逆光',
    grade: 'warm',
  },
  animeCool: {
    file: 'anime-vivid-256.onnx',
    size: 256,
    layout: 'nhwc',
    label: '动漫·青空',
    hint: '清新风格加冷调，天空更蓝',
    grade: 'cool',
  },
  animeFilm: {
    file: 'anime-vivid-256.onnx',
    size: 256,
    layout: 'nhwc',
    label: '动漫·胶片',
    hint: '清新风格加胶片褪色，柔和有颗粒感',
    grade: 'film',
  },
};

export function isAiStyle(style: string): style is AiStyle {
  return style in AI_MODELS;
}

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
ort.env.logLevel = 'error';

let epPromise: Promise<string[]> | null = null;

/** 有 WebGPU 就优先用它，否则退回 wasm（单线程，较慢但能跑） */
function executionProviders(): Promise<string[]> {
  if (!epPromise) {
    const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    epPromise = Promise.resolve(hasGpu ? ['webgpu', 'wasm'] : ['wasm']);
  }
  return epPromise;
}

const CACHE_NAME = 'framekit-models-v1';

async function fetchModel(file: string, onProgress?: (p: number) => void): Promise<ArrayBuffer> {
  const url = `models/${file}`;
  try {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit) {
      onProgress?.(1);
      return hit.arrayBuffer();
    }
  } catch {
    // 隐私模式等场景下 CacheStorage 不可用，直接走网络
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`模型下载失败（${res.status}）`);
  const total = Number(res.headers.get('content-length')) || 0;
  let buf: ArrayBuffer;
  if (res.body && total > 0) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onProgress?.(received / total);
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    buf = merged.buffer;
  } else {
    buf = await res.arrayBuffer();
    onProgress?.(1);
  }
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(url, new Response(buf.slice(0), { headers: { 'content-type': 'application/octet-stream' } }));
  } catch {
    // 缓存失败不影响使用
  }
  return buf;
}

const sessions = new Map<string, Promise<ort.InferenceSession>>();

export function loadAiModel(style: AiStyle, onProgress?: (p: number) => void): Promise<ort.InferenceSession> {
  const file = AI_MODELS[style].file;
  let s = sessions.get(file);
  if (!s) {
    s = (async () => {
      const spec = AI_MODELS[style];
      const [buf, eps] = await Promise.all([fetchModel(spec.file, onProgress), executionProviders()]);
      try {
        return await ort.InferenceSession.create(buf, { executionProviders: eps });
      } catch (e) {
        if (eps.length > 1) {
          // WebGPU 初始化失败时退回 wasm
          return await ort.InferenceSession.create(buf, { executionProviders: ['wasm'] });
        }
        throw e;
      }
    })();
    sessions.set(file, s);
    s.catch(() => sessions.delete(file));
  }
  return s;
}

/** 预热：只下载模型不推理 */
export function warmUp(style: AiStyle): void {
  void loadAiModel(style).catch(() => undefined);
}

function squareOf(src: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  const side = Math.min(src.width, src.height);
  ctx.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, size, size);
  return c;
}

/** cover 方式把正方形结果铺回原尺寸 */
function coverBack(square: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  const scale = Math.max(w / square.width, h / square.height);
  const dw = square.width * scale;
  const dh = square.height * scale;
  ctx.drawImage(square, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return out;
}

/**
 * 对一张图做 AI 动漫风格转换。
 * 模型输出在 [-1,1]，转回 0~255；结果按原图宽高铺回（非正方形时居中裁切后再铺满）。
 */
export async function applyAiStyle(
  src: HTMLCanvasElement,
  style: AiStyle,
  onProgress?: (p: number) => void,
): Promise<HTMLCanvasElement> {
  const spec = AI_MODELS[style];
  const session = await loadAiModel(style, onProgress);
  const size = spec.size;
  const square = squareOf(src, size);
  const px = square.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, size, size).data;
  const n = size * size;

  const input = new Float32Array(n * 3);
  if (spec.layout === 'nhwc') {
    for (let i = 0; i < n; i++) {
      input[i * 3] = (px[i * 4] / 255) * 2 - 1;
      input[i * 3 + 1] = (px[i * 4 + 1] / 255) * 2 - 1;
      input[i * 3 + 2] = (px[i * 4 + 2] / 255) * 2 - 1;
    }
  } else {
    for (let i = 0; i < n; i++) {
      input[i] = (px[i * 4] / 255) * 2 - 1;
      input[n + i] = (px[i * 4 + 1] / 255) * 2 - 1;
      input[2 * n + i] = (px[i * 4 + 2] / 255) * 2 - 1;
    }
  }

  const shape = spec.layout === 'nhwc' ? [1, size, size, 3] : [1, 3, size, size];
  const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', input, shape) };
  const result = await session.run(feeds);
  const out = result[session.outputNames[0]].data as Float32Array;

  const res = document.createElement('canvas');
  res.width = size;
  res.height = size;
  const rctx = res.getContext('2d')!;
  const img = rctx.createImageData(size, size);
  const to255 = (v: number) => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
  if (spec.layout === 'nhwc') {
    for (let i = 0; i < n; i++) {
      img.data[i * 4] = to255(out[i * 3]);
      img.data[i * 4 + 1] = to255(out[i * 3 + 1]);
      img.data[i * 4 + 2] = to255(out[i * 3 + 2]);
      img.data[i * 4 + 3] = 255;
    }
  } else {
    for (let i = 0; i < n; i++) {
      img.data[i * 4] = to255(out[i]);
      img.data[i * 4 + 1] = to255(out[n + i]);
      img.data[i * 4 + 2] = to255(out[2 * n + i]);
      img.data[i * 4 + 3] = 255;
    }
  }
  rctx.putImageData(img, 0, 0);

  if (spec.grade) applyGrade(res, spec.grade);
  return coverBack(res, src.width, src.height);
}

/** 当前环境的推理速度说明，用于界面提示 */
/** 出片调色：只动色彩，不改变画面结构 */
function applyGrade(canvas: HTMLCanvasElement, grade: Grade): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    if (grade === 'warm') {
      r = r * 1.06 + 8;
      g = g * 1.01 + 2;
      b = b * 0.93;
    } else if (grade === 'cool') {
      r = r * 0.9;
      g = g * 1.01 + 2;
      b = b * 1.16 + 10;
    } else {
      // 胶片：抬黑、降饱和、略偏暖
      r = r * 0.86 + 27;
      g = g * 0.86 + 22;
      b = b * 0.86 + 24;
      const l = (r + g + b) / 3;
      r = l + (r - l) * 0.88;
      g = l + (g - l) * 0.88;
      b = l + (b - l) * 0.88;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
}

/** 每帧大致耗时（秒），用于导出前的预估 */
export function aiFrameSeconds(style: AiStyle): number {
  const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  if (gpu) return AI_MODELS[style].size >= 512 ? 2 : 1;
  // 有跨源隔离才能开 wasm 多线程；实测 4 线程比单线程快约 3 倍
  const threaded = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  if (threaded) return AI_MODELS[style].size >= 512 ? 5.5 : 1.4;
  return AI_MODELS[style].size >= 512 ? 22 : 5;
}

export function aiSpeedHint(style: AiStyle): string {
  const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const sec = aiFrameSeconds(style);
  if (gpu) return `检测到 GPU，每帧约 ${sec} 秒（首次需下载模型）`;
  const threaded = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  if (threaded) return `已启用多线程推理，每帧约 ${sec} 秒`;
  return `没有 GPU 和多线程加速，每帧约 ${sec} 秒`;
}

export function aiTotalHint(style: AiStyle, frames: number): string {
  const total = Math.round(aiFrameSeconds(style) * (frames + 3));
  return total >= 60 ? `预计约 ${Math.round(total / 6) / 10} 分钟` : `预计约 ${total} 秒`;
}
