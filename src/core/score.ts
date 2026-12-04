import type { Metrics } from './types';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function toGray(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const gray = new Float32Array(w * h);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }
  return gray;
}

/** 拉普拉斯响应的方差，越大越清晰 */
function laplacianVariance(gray: Float32Array, w: number, h: number): number {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/** 归一化清晰度：对数刻度，2~300 之间映射到 0~1 */
function normalizeSharpness(variance: number): number {
  const lo = Math.log(3);
  const hi = Math.log(600);
  return clamp01((Math.log(variance + 1) - lo) / (hi - lo));
}

/** 边缘密度：相邻像素梯度超过阈值的比例 */
function edgeDensity(gray: Float32Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number): number {
  let count = 0;
  let total = 0;
  for (let y = Math.max(1, y0); y < Math.min(h - 1, y1); y++) {
    for (let x = Math.max(1, x0); x < Math.min(w - 1, x1); x++) {
      const i = y * w + x;
      const gx = Math.abs(gray[i + 1] - gray[i - 1]);
      const gy = Math.abs(gray[i + w] - gray[i - w]);
      if (gx + gy > 40) count++;
      total++;
    }
  }
  return total === 0 ? 0 : count / total;
}

/** Hasler & Süsstrunk 色彩丰富度，归一化到 0~1 */
function colorfulness(data: Uint8ClampedArray): number {
  let rg = 0;
  let yb = 0;
  let rg2 = 0;
  let yb2 = 0;
  const n = data.length / 4;
  for (let p = 0; p < data.length; p += 4) {
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const a = r - g;
    const c = 0.5 * (r + g) - b;
    rg += a;
    yb += c;
    rg2 += a * a;
    yb2 += c * c;
  }
  const mr = rg / n;
  const my = yb / n;
  const stdR = Math.sqrt(Math.max(0, rg2 / n - mr * mr));
  const stdY = Math.sqrt(Math.max(0, yb2 / n - my * my));
  const value = Math.sqrt(stdR * stdR + stdY * stdY) + 0.3 * Math.sqrt(mr * mr + my * my);
  return clamp01(value / 120);
}

export function analyze(canvas: HTMLCanvasElement): Metrics {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const { width: w, height: h } = canvas;
  const { data } = ctx.getImageData(0, 0, w, h);
  const gray = toGray(data, w, h);

  const variance = laplacianVariance(gray, w, h);
  const sharpness = normalizeSharpness(variance);

  // 曝光：亮度均值靠近 0.5、高光/暗部裁切少
  let sum = 0;
  let clip = 0;
  for (let i = 0; i < gray.length; i++) {
    sum += gray[i];
    if (gray[i] < 8 || gray[i] > 247) clip++;
  }
  const mean = sum / gray.length / 255;
  const clipRatio = clip / gray.length;
  const exposure = clamp01(1 - Math.abs(mean - 0.5) * 1.6 - clipRatio * 1.5);

  // 主体：中心区域的边缘密度高于四周，说明主体集中
  const cw = Math.floor(w * 0.25);
  const ch = Math.floor(h * 0.25);
  const centerEdge = edgeDensity(gray, w, h, cw, ch, w - cw, h - ch);
  const fullEdge = edgeDensity(gray, w, h, 1, 1, w - 1, h - 1);
  const contrast = fullEdge > 0.001 ? centerEdge / (fullEdge + 0.001) : 0;
  const subject = clamp01(0.55 * clamp01((contrast - 0.6) / 0.9) + 0.45 * clamp01(centerEdge / 0.22));

  const color = colorfulness(data);

  return { sharpness, exposure, subject, color };
}

/** 综合质量分 0-100（不含去重与多样性） */
export function qualityScore(m: Metrics): number {
  const v = 0.36 * m.sharpness + 0.2 * m.exposure + 0.3 * m.subject + 0.14 * m.color;
  return Math.round(clamp01(v) * 100);
}
