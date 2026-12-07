import type { Adjust, TextSpec } from './types';
import { fontById } from './text';
import { applyAiStyle, isAiStyle, type AiStyle } from './ai';

export type Style =
  | 'original'
  | 'animeFace'
  | 'animeSoft'
  | 'animeVivid'
  | 'animeWarm'
  | 'animeCool'
  | 'animeFilm'
  | 'comic'
  | 'flat'
  | 'ink'
  | 'halftone'
  | 'mono'
  | 'print'
  | 'pixel';

export { isAiStyle, applyAiStyle, aiSpeedHint, aiTotalHint, aiFrameSeconds, AI_MODELS, type AiStyle } from './ai';

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画布导出失败'))), type, quality);
  });
}

/** 按单帧设置调亮度、对比度与水平翻转 */
export function applyAdjust(src: HTMLCanvasElement, adj: Adjust): HTMLCanvasElement {
  if (adj.brightness === 0 && adj.contrast === 0 && !adj.flip) return src;
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d')!;
  const parts: string[] = [];
  if (adj.brightness !== 0) parts.push(`brightness(${Math.max(0, 1 + adj.brightness / 100)})`);
  if (adj.contrast !== 0) parts.push(`contrast(${Math.max(0, 1 + adj.contrast / 100)})`);
  if (parts.length > 0) ctx.filter = parts.join(' ');
  if (adj.flip) {
    ctx.translate(out.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(src, 0, 0);
  return out;
}

/** 居中裁成正方形 */
export function centerSquare(src: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d')!;
  const side = Math.min(src.width, src.height);
  const sx = (src.width - side) / 2;
  const sy = (src.height - side) / 2;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, sx, sy, side, side, 0, 0, size, size);
  return out;
}

/** cover 方式填满目标尺寸 */
export function coverResize(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  const scale = Math.max(w / src.width, h / src.height);
  const dw = src.width * scale;
  const dh = src.height * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return out;
}

/** 纯色背景抠图：从四角出发做洪水填充，容差内的像素变透明；去掉太多说明主体被误伤，回退原图 */
export function cutoutBackground(
  src: HTMLCanvasElement,
  tolerance = 30,
): { canvas: HTMLCanvasElement; removed: number } {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const { data, width: w, height: h } = img;

  const seeds = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  const visited = new Uint8Array(w * h);
  const stack: number[] = [];
  const seedColors: number[][] = [];

  for (const [sx, sy] of seeds) {
    const idx = (sy * w + sx) * 4;
    seedColors.push([data[idx], data[idx + 1], data[idx + 2]]);
    stack.push(sy * w + sx);
  }

  const near = (i: number): boolean => {
    const p = i * 4;
    for (const c of seedColors) {
      const d = Math.abs(data[p] - c[0]) + Math.abs(data[p + 1] - c[1]) + Math.abs(data[p + 2] - c[2]);
      if (d <= tolerance * 3) return true;
    }
    return false;
  };

  while (stack.length) {
    const i = stack.pop()!;
    if (visited[i]) continue;
    visited[i] = 1;
    if (!near(i)) continue;
    data[i * 4 + 3] = 0;
    const x = i % w;
    const y = (i - x) / w;
    if (x > 0) stack.push(i - 1);
    if (x < w - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - w);
    if (y < h - 1) stack.push(i + w);
  }

  let cleared = 0;
  for (let i = 0; i < visited.length; i++) if (data[i * 4 + 3] === 0) cleared++;
  const removed = cleared / visited.length;
  if (removed > 0.75) {
    // 主体和背景颜色太接近，抠图会把画面吃光，直接保留原图
    const keep = document.createElement('canvas');
    keep.width = src.width;
    keep.height = src.height;
    keep.getContext('2d')!.drawImage(src, 0, 0);
    return { canvas: keep, removed };
  }
  // 羽化边缘：3x3 平均一次，去掉抠图后的锯齿
  const alpha = new Float32Array(visited.length);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          sum += alpha[ny * w + nx];
          n++;
        }
      }
      data[(y * w + x) * 4 + 3] = sum / n;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: out, removed };
}

/** 给不透明区域加一圈描边（默认白色），用于防锯齿 */
export function addOutline(src: HTMLCanvasElement, px: number, color = '#ffffff'): HTMLCanvasElement {
  if (px <= 0) return src;
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const w = src.width;
  const h = src.height;
  const base = document.createElement('canvas');
  base.width = w;
  base.height = h;
  const bctx = base.getContext('2d', { willReadFrequently: true })!;
  bctx.drawImage(src, 0, 0);
  const img = bctx.getImageData(0, 0, w, h);
  const alpha = new Uint8ClampedArray(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];

  // 形态学膨胀
  const dilated = new Uint8ClampedArray(w * h);
  const r = Math.round(px);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let dy = -r; dy <= r && m === 0; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          if (alpha[ny * w + nx] > 24) {
            m = 255;
            break;
          }
        }
      }
      dilated[y * w + x] = m;
    }
  }

  const stroke = ctx.createImageData(w, h);
  const rgb = hexToRgb(color);
  for (let i = 0; i < dilated.length; i++) {
    stroke.data[i * 4] = rgb[0];
    stroke.data[i * 4 + 1] = rgb[1];
    stroke.data[i * 4 + 2] = rgb[2];
    stroke.data[i * 4 + 3] = dilated[i];
  }
  ctx.putImageData(stroke, 0, 0);
  ctx.drawImage(base, 0, 0);
  return out;
}

function hexToRgb(hex: string): [number, number, number] {
  const v = hex.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

/** 详情页横幅：先用同一帧铺满并模糊做底，再把画面主体放进中间，避免拉伸变形 */
export function makeBanner(src: HTMLCanvasElement, w = 750, h = 400): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;

  const bg = coverResize(src, w, h);
  ctx.filter = 'blur(18px) brightness(0.82) saturate(1.1)';
  ctx.drawImage(bg, 0, 0);
  ctx.filter = 'none';

  const scale = Math.min(w / src.width, h / src.height);
  const dw = src.width * scale;
  const dh = src.height * scale;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return out;
}

/** 导出风格：先降噪再分色，避免出现麻点 */
export function applyStyle(src: HTMLCanvasElement, style: Style, strength = 60): HTMLCanvasElement {
  if (style === 'original') return src;
  const w = src.width;
  const h = src.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const t = Math.min(1, Math.max(0, strength / 100));
  const s = w / 240;

  const base = document.createElement('canvas');
  base.width = w;
  base.height = h;
  const bctx = base.getContext('2d', { willReadFrequently: true })!;
  bctx.drawImage(src, 0, 0);
  const source = bctx.getImageData(0, 0, w, h);

  /** 预乘 alpha 的盒式模糊，两遍近似高斯；透明图边缘不会发黑 */
  const blur = (input: Uint8ClampedArray, radius: number, passes = 2): Uint8ClampedArray => {
    if (radius < 0.5) return new Uint8ClampedArray(input);
    const r = Math.max(1, Math.round(radius));
    const n = w * h;
    let a = new Float32Array(n * 4);
    const b = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const al = input[i * 4 + 3] / 255;
      a[i * 4] = input[i * 4] * al;
      a[i * 4 + 1] = input[i * 4 + 1] * al;
      a[i * 4 + 2] = input[i * 4 + 2] * al;
      a[i * 4 + 3] = input[i * 4 + 3];
    }
    const win = 2 * r + 1;
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        let sr = 0, sg = 0, sb = 0, sa = 0;
        for (let x = -r; x <= r; x++) {
          const i = (row + Math.min(w - 1, Math.max(0, x))) * 4;
          sr += a[i]; sg += a[i + 1]; sb += a[i + 2]; sa += a[i + 3];
        }
        for (let x = 0; x < w; x++) {
          const o = (row + x) * 4;
          b[o] = sr / win; b[o + 1] = sg / win; b[o + 2] = sb / win; b[o + 3] = sa / win;
          const ia = (row + Math.min(w - 1, x + r + 1)) * 4;
          const ir = (row + Math.max(0, x - r)) * 4;
          sr += a[ia] - a[ir]; sg += a[ia + 1] - a[ir + 1]; sb += a[ia + 2] - a[ir + 2]; sa += a[ia + 3] - a[ir + 3];
        }
      }
      for (let x = 0; x < w; x++) {
        let sr = 0, sg = 0, sb = 0, sa = 0;
        for (let y = -r; y <= r; y++) {
          const i = (Math.min(h - 1, Math.max(0, y)) * w + x) * 4;
          sr += b[i]; sg += b[i + 1]; sb += b[i + 2]; sa += b[i + 3];
        }
        for (let y = 0; y < h; y++) {
          const o = (y * w + x) * 4;
          a[o] = sr / win; a[o + 1] = sg / win; a[o + 2] = sb / win; a[o + 3] = sa / win;
          const ia = (Math.min(h - 1, y + r + 1) * w + x) * 4;
          const ir = (Math.max(0, y - r) * w + x) * 4;
          sr += b[ia] - b[ir]; sg += b[ia + 1] - b[ir + 1]; sb += b[ia + 2] - b[ir + 2]; sa += b[ia + 3] - b[ir + 3];
        }
      }
    }
    const res = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      const al = a[i * 4 + 3];
      const k = al > 0.5 ? 255 / al : 0;
      res[i * 4] = a[i * 4] * k;
      res[i * 4 + 1] = a[i * 4 + 1] * k;
      res[i * 4 + 2] = a[i * 4 + 2] * k;
      res[i * 4 + 3] = al;
    }
    return res;
  };

  const saturate = (d: Uint8ClampedArray, k: number) => {
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i] = l + (d[i] - l) * k;
      d[i + 1] = l + (d[i + 1] - l) * k;
      d[i + 2] = l + (d[i + 2] - l) * k;
    }
  };

  /** gamma < 1 提亮暗部，> 1 压暗 */
  const gamma = (d: Uint8ClampedArray, g: number) => {
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(v / 255, g);
    for (let i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]];
      d[i + 1] = lut[d[i + 1]];
      d[i + 2] = lut[d[i + 2]];
    }
  };

  /** Bayer 抖动分色，减轻天空等平滑区域的色带 */
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const posterize = (d: Uint8ClampedArray, levels: number, dither = 0.6) => {
    const step = 255 / (levels - 1);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const jitter = ((BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16 - 0.5) * dither;
        // 只在亮度上抖动，再按比例缩放 RGB，避免彩色噪点
        const l = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
        const lq = Math.min(255, Math.round(l / step + jitter) * step);
        if (l < 1) {
          d[p] = d[p + 1] = d[p + 2] = lq;
          continue;
        }
        const k = lq / l;
        d[p] = d[p] * k;
        d[p + 1] = d[p + 1] * k;
        d[p + 2] = d[p + 2] * k;
      }
    }
  };

  const halftone = (cell: number, inkColor = '#141210', paper = '#ffffff', contrast = 1.08) => {
    const mono = blur(source.data, 1.2 * s, 1);
    gamma(mono, 1 / contrast);
    const c2 = document.createElement('canvas');
    c2.width = w;
    c2.height = h;
    const cctx = c2.getContext('2d', { willReadFrequently: true })!;
    const img = cctx.createImageData(w, h);
    for (let i = 0; i < mono.length; i += 4) {
      const l = 0.299 * mono[i] + 0.587 * mono[i + 1] + 0.114 * mono[i + 2];
      img.data[i] = l;
      img.data[i + 1] = l;
      img.data[i + 2] = l;
      img.data[i + 3] = mono[i + 3];
    }
    cctx.putImageData(img, 0, 0);

    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = inkColor;
    const c = Math.max(2, Math.round(cell));
    for (let y = 0; y < h; y += c) {
      for (let x = 0; x < w; x += c) {
        let sum = 0;
        let cnt = 0;
        for (let yy = y; yy < Math.min(y + c, h); yy++) {
          for (let xx = x; xx < Math.min(x + c, w); xx++) {
            sum += img.data[(yy * w + xx) * 4];
            cnt++;
          }
        }
        const lum = sum / cnt / 255;
        const r = (1 - lum) * c * 0.72;
        if (r > 0.35) {
          ctx.beginPath();
          ctx.arc(x + c / 2, y + c / 2, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  };

  /** 直方图 k-means 调色板分色：颜色取自画面本身，色块干净无偏色 */
  const quantize = (d: Uint8ClampedArray, ww: number, hh: number, k: number): Uint8Array => {
    const BIN = 32768;
    const sumR = new Float32Array(BIN), sumG = new Float32Array(BIN), sumB = new Float32Array(BIN), cnt = new Float32Array(BIN);
    for (let i = 0; i < ww * hh; i++) {
      const p = i * 4;
      if (d[p + 3] < 64) continue;
      const b = ((d[p] >> 3) << 10) | ((d[p + 1] >> 3) << 5) | (d[p + 2] >> 3);
      sumR[b] += d[p]; sumG[b] += d[p + 1]; sumB[b] += d[p + 2]; cnt[b]++;
    }
    const bins: number[] = [];
    for (let b = 0; b < BIN; b++) if (cnt[b] > 0) bins.push(b);
    const centers: number[][] = [];
    if (bins.length > 0) {
      let first = bins[0];
      for (const b of bins) if (cnt[b] > cnt[first]) first = b;
      centers.push([sumR[first] / cnt[first], sumG[first] / cnt[first], sumB[first] / cnt[first]]);
      while (centers.length < Math.min(k, bins.length)) {
        let best = -1, bestScore = 0;
        for (const b of bins) {
          const r = sumR[b] / cnt[b], g = sumG[b] / cnt[b], bl = sumB[b] / cnt[b];
          let md = Infinity;
          for (const c of centers) {
            const dd = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (bl - c[2]) ** 2;
            if (dd < md) md = dd;
          }
          const score = md * Math.sqrt(cnt[b]);
          if (score > bestScore) { bestScore = score; best = b; }
        }
        if (best < 0) break;
        centers.push([sumR[best] / cnt[best], sumG[best] / cnt[best], sumB[best] / cnt[best]]);
      }
      for (let it = 0; it < 6; it++) {
        const acc = centers.map(() => [0, 0, 0, 0]);
        for (const b of bins) {
          const r = sumR[b] / cnt[b], g = sumG[b] / cnt[b], bl = sumB[b] / cnt[b];
          let bi = 0, bd = Infinity;
          for (let c = 0; c < centers.length; c++) {
            const dd = (r - centers[c][0]) ** 2 + (g - centers[c][1]) ** 2 + (bl - centers[c][2]) ** 2;
            if (dd < bd) { bd = dd; bi = c; }
          }
          const wgt = cnt[b];
          acc[bi][0] += r * wgt; acc[bi][1] += g * wgt; acc[bi][2] += bl * wgt; acc[bi][3] += wgt;
        }
        for (let c = 0; c < centers.length; c++) {
          if (acc[c][3] > 0) {
            centers[c][0] = acc[c][0] / acc[c][3];
            centers[c][1] = acc[c][1] / acc[c][3];
            centers[c][2] = acc[c][2] / acc[c][3];
          }
        }
      }
    }
    const map = new Int16Array(BIN).fill(-1);
    for (const b of bins) {
      const r = sumR[b] / cnt[b], g = sumG[b] / cnt[b], bl = sumB[b] / cnt[b];
      let bi = 0, bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const dd = (r - centers[c][0]) ** 2 + (g - centers[c][1]) ** 2 + (bl - centers[c][2]) ** 2;
        if (dd < bd) { bd = dd; bi = c; }
      }
      map[b] = bi;
    }
    const idx = new Uint8Array(ww * hh);
    for (let i = 0; i < ww * hh; i++) {
      const p = i * 4;
      const b = ((d[p] >> 3) << 10) | ((d[p + 1] >> 3) << 5) | (d[p + 2] >> 3);
      const ci = map[b] >= 0 ? map[b] : 0;
      idx[i] = ci;
      const c = centers[ci];
      if (c) {
        d[p] = c[0];
        d[p + 1] = c[1];
        d[p + 2] = c[2];
      }
    }
    return idx;
  };

  /** 按色块边界描线：自适应控制线条密度，避免毛发、木纹等细节糊成一团；thick 为膨胀次数 */
  const outline = (idx: Uint8Array, d: Uint8ClampedArray, thick: number, color: [number, number, number], minEdge = 20, maxDensity = 0.07) => {
    const n = w * h;
    const gray = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      gray[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    }
    const mag = new Float32Array(n);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - 1] + gray[i + w - 1]);
        const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - (gray[i - w - 1] + 2 * gray[i - w] + gray[i - w + 1]);
        mag[i] = Math.sqrt(gx * gx + gy * gy) / 4;
      }
    }
    let mask = new Uint8Array(n);
    let thr = minEdge;
    for (let attempt = 0; attempt < 8; attempt++) {
      mask = new Uint8Array(n);
      let count = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (d[i * 4 + 3] < 64) continue;
          const r = x < w - 1 ? idx[i + 1] : idx[i];
          const b = y < h - 1 ? idx[i + w] : idx[i];
          if (r === idx[i] && b === idx[i]) continue;
          const m = Math.max(mag[i], x < w - 1 ? mag[i + 1] : 0, y < h - 1 ? mag[i + w] : 0);
          if (m >= thr) {
            mask[i] = 1;
            count++;
          }
        }
      }
      if (count / n <= maxDensity) break;
      thr *= 1.35;
    }
    // 开运算：去掉孤立噪点，保留连续轮廓
    const opened = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        const nb = mask[i - 1] + mask[i + 1] + mask[i - w] + mask[i + w];
        if (nb >= 2) opened[i] = 1;
      }
    }
    mask = opened;
    for (let s2 = 0; s2 < thick; s2++) {
      const next = new Uint8Array(mask);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!mask[i]) continue;
          next[i - 1] = 1;
          next[i + 1] = 1;
          next[i - w] = 1;
          next[i + w] = 1;
        }
      }
      mask = next;
    }
    for (let i = 0; i < n; i++) {
      if (!mask[i]) continue;
      const p = i * 4;
      for (let k = 0; k < 3; k++) d[p + k] = color[k];
    }
  };

  switch (style) {
    case 'comic': {
      // 日漫感：平滑后按画面调色板分色，色块边界勾细线
      const d = blur(source.data, (2 + 0.8 * t) * s);
      saturate(d, 1.25);
      gamma(d, 0.98);
      const idx = quantize(d, w, h, Math.round(8 + t));
      outline(idx, d, 1 + (t > 0.7 ? 1 : 0), [24, 18, 14], 26);
      const img = ctx.createImageData(w, h);
      img.data.set(d);
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'flat': {
      // 扁平色块：大半径平滑 + 少色调色板，不描边
      const d = blur(source.data, (3 + 2 * t) * s);
      saturate(d, 1.3);
      gamma(d, 0.95);
      quantize(d, w, h, Math.round(6 - t));
      const img = ctx.createImageData(w, h);
      img.data.set(d);
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'ink': {
      // 美漫粗描边
      const d = blur(source.data, (2.2 + 0.6 * t) * s);
      saturate(d, 1.3);
      gamma(d, 0.98);
      const idx = quantize(d, w, h, Math.round(6 + t));
      outline(idx, d, 1 + Math.round(2 * t), [12, 10, 8], 26);
      const img = ctx.createImageData(w, h);
      img.data.set(d);
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'mono': {
      const d = blur(source.data, 1 * s, 1);
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = d[i + 1] = d[i + 2] = l;
      }
      gamma(d, 0.85);
      posterize(d, Math.round(6 - 2 * t), 0.4);
      const img = ctx.createImageData(w, h);
      img.data.set(d);
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'print':
      // 复古印刷：暖纸底 + 棕色油墨网点
      halftone((2.4 + 2 * t) * s, '#3b2a1c', '#f6ecd9', 1.15);
      break;
    case 'pixel': {
      // 像素画：按像素块大小平滑，缩小后用调色板分色，最近邻放大
      const side = Math.max(40, Math.round(88 - 40 * t));
      const block = w / side;
      const d = blur(source.data, block * 1.1, 1);
      saturate(d, 1.15);
      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      const tctx = tmp.getContext('2d', { willReadFrequently: true })!;
      const img = tctx.createImageData(w, h);
      img.data.set(d);
      tctx.putImageData(img, 0, 0);
      const small = document.createElement('canvas');
      small.width = side;
      small.height = side;
      const sctx = small.getContext('2d', { willReadFrequently: true })!;
      sctx.drawImage(tmp, 0, 0, side, side);
      const sd = sctx.getImageData(0, 0, side, side);
      quantize(sd.data, side, side, 10);
      sctx.putImageData(sd, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      break;
    }
    default:
      halftone((3 + 3 * t) * s);
  }

  // 保留原图的透明区域
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return out;
}

/**
 * 风格统一入口：AI 动漫风格走 ONNX 模型（异步），其余为快速滤镜（同步）。
 * onProgress 只在下载模型时回调 0~1。
 */
export async function styleImage(
  src: HTMLCanvasElement,
  style: Style,
  strength = 60,
  onProgress?: (p: number) => void,
): Promise<HTMLCanvasElement> {
  if (isAiStyle(style)) return applyAiStyle(src, style as AiStyle, onProgress);
  return applyStyle(src, style, strength);
}


/** 圆角矩形：不依赖 ctx.roundRect，兼容老浏览器 */
function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 圆角矩形边界上的点与法线，用来做波浪边 */
function roundedRectPoint(t: number, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  const P = 2 * (w - 2 * rr) + 2 * (h - 2 * rr) + 2 * Math.PI * rr;
  let d = t * P;
  const segs = [
    { len: w - 2 * rr, at: (u: number) => ({ px: x + rr + u, py: y, nx: 0, ny: -1 }) },
    {
      len: (Math.PI * rr) / 2,
      at: (u: number) => {
        const a = -Math.PI / 2 + u / rr;
        return { px: x + w - rr + Math.cos(a) * rr, py: y + rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) };
      },
    },
    { len: h - 2 * rr, at: (u: number) => ({ px: x + w, py: y + rr + u, nx: 1, ny: 0 }) },
    {
      len: (Math.PI * rr) / 2,
      at: (u: number) => {
        const a = u / rr;
        return { px: x + w - rr + Math.cos(a) * rr, py: y + h - rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) };
      },
    },
    { len: w - 2 * rr, at: (u: number) => ({ px: x + w - rr - u, py: y + h, nx: 0, ny: 1 }) },
    {
      len: (Math.PI * rr) / 2,
      at: (u: number) => {
        const a = Math.PI / 2 + u / rr;
        return { px: x + rr + Math.cos(a) * rr, py: y + h - rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) };
      },
    },
    { len: h - 2 * rr, at: (u: number) => ({ px: x, py: y + h - rr - u, nx: -1, ny: 0 }) },
    {
      len: (Math.PI * rr) / 2,
      at: (u: number) => {
        const a = Math.PI + u / rr;
        return { px: x + rr + Math.cos(a) * rr, py: y + rr + Math.sin(a) * rr, nx: Math.cos(a), ny: Math.sin(a) };
      },
    },
  ];
  for (const seg of segs) {
    if (d <= seg.len) return seg.at(d);
    d -= seg.len;
  }
  return segs[0].at(0);
}

/** 波浪边：沿圆角矩形走一圈，法线方向做正弦起伏 */
function wavyPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  amp: number,
  waves: number,
) {
  const N = 260;
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = roundedRectPoint(t, x, y, w, h, r);
    const off = Math.sin(t * Math.PI * 2 * waves) * amp;
    const px = p.px + p.nx * off;
    const py = p.py + p.ny * off;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * 在图上写字：位置按九宫格，字号与描边按 240 宽的设计值等比缩放，
 * 超宽时自动缩字号；支持字体、背景、投影、手写感、竖排、渐变与波浪边贴纸。
 */
export function addText(src: HTMLCanvasElement, spec: TextSpec, override?: string): HTMLCanvasElement {
  const content = (override ?? spec.content).trim();
  if (!spec.enabled || !content) return src;
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  ctx.textBaseline = 'middle';

  const scale = out.width / 240;
  const font = fontById(spec.font);
  const lines = content.split('\n').slice(0, 3);
  const maxW = out.width * 0.9;
  const maxH = out.height * 0.9;
  const setFont = (px: number) => {
    ctx.font = `${font.weight} ${px}px ${font.stack}`;
  };

  /** 文字块尺寸：横排按行宽，竖排按列数 × 每列字数 */
  const measure = (px: number) => {
    setFont(px);
    if (spec.vertical) {
      const cols = lines.length;
      const maxChars = Math.max(...lines.map((l) => Array.from(l).length));
      return { w: cols * px * 1.16, h: maxChars * px * 0.98 };
    }
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    return { w: widest, h: lines.length * px * 1.22 };
  };

  let size = Math.max(8, spec.size * scale);
  let box = measure(size);
  for (let i = 0; i < 24 && (box.w > maxW || box.h > maxH); i++) {
    size *= 0.92;
    box = measure(size);
  }

  const padX = spec.sticker
    ? size * (spec.vertical ? 0.8 : 0.55)
    : spec.bg === 'capsule'
      ? size * 0.55
      : spec.bg === 'marker'
        ? size * 0.3
        : 0;
  const padY = spec.sticker
    ? size * (spec.vertical ? 0.35 : 0.45)
    : spec.bg === 'capsule'
      ? size * 0.4
      : spec.bg === 'marker'
        ? size * 0.18
        : 0;
  const boxW = box.w + padX * 2;
  const boxH = box.h + padY * 2;

  const margin = Math.max(4, 12 * scale);
  const pos = spec.position;
  const align = pos.endsWith('left') ? 'left' : pos.endsWith('right') ? 'right' : 'center';
  const boxLeft = align === 'left' ? margin : align === 'right' ? out.width - margin - boxW : (out.width - boxW) / 2;
  const boxTop = pos.startsWith('top')
    ? margin
    : pos.startsWith('bottom')
      ? out.height - margin - boxH
      : (out.height - boxH) / 2;

  // 贴纸整体轻微歪一点，更像贴上去的
  const tilt = spec.sticker ? ((spec.stickerTilt ?? -2.6) * Math.PI) / 180 : 0;
  if (tilt) {
    ctx.save();
    ctx.translate(boxLeft + boxW / 2, boxTop + boxH / 2);
    ctx.rotate(tilt);
    ctx.translate(-(boxLeft + boxW / 2), -(boxTop + boxH / 2));
  }

  if (spec.sticker) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 8 * scale;
    ctx.shadowOffsetY = 3 * scale;
    ctx.fillStyle = spec.stickerColor;
    const baseWaves = (2 * (boxW + boxH)) / (size * 1.5);
    const waves = Math.max(6, Math.round(baseWaves * (spec.stickerWaves ?? 1)));
    wavyPath(ctx, boxLeft, boxTop, boxW, boxH, boxH * 0.18, size * 0.075, waves);
    ctx.fill();
    ctx.restore();
  } else if (spec.bg !== 'none') {
    ctx.save();
    ctx.fillStyle = spec.bgColor;
    const radius = spec.bg === 'capsule' ? boxH / 2 : Math.min(10 * scale, boxH / 3);
    roundRectPath(ctx, boxLeft, boxTop, boxW, boxH, radius);
    ctx.fill();
    ctx.restore();
  }

  // 渐变填充：从文字块顶部到底部
  let fill: string | CanvasGradient = spec.color;
  if (spec.gradient) {
    const g = ctx.createLinearGradient(0, boxTop, 0, boxTop + boxH);
    g.addColorStop(0, spec.color);
    g.addColorStop(1, spec.color2);
    fill = g;
  }

  const strokeW = spec.stroke * scale;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  if (spec.shadow > 0) {
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = spec.shadow * scale;
    ctx.shadowOffsetY = spec.shadow * scale * 0.4;
  }

  /** 收集每个字的中心点，横排、竖排、手写共用一套绘制 */
  const glyphs: { ch: string; x: number; y: number; seed: number }[] = [];
  const textLeft = boxLeft + padX;
  const textW = boxW - padX * 2;

  if (spec.vertical) {
    const colW = size * 1.16;
    const charH = size * 0.98;
    lines.forEach((line, ci) => {
      const chars = Array.from(line);
      const cx = textLeft + colW * (lines.length - 1 - ci) + colW / 2;
      const startY = boxTop + padY + (box.h - chars.length * charH) / 2;
      chars.forEach((ch, k) => {
        glyphs.push({ ch, x: cx, y: startY + charH * (k + 0.5), seed: ch.charCodeAt(0) + ci * 31 + k * 17 });
      });
    });
  } else {
    const lineH = size * 1.22;
    lines.forEach((line, li) => {
      const chars = Array.from(line);
      setFont(size);
      const widths = chars.map((ch) => ctx.measureText(ch).width);
      const total = widths.reduce((a, b) => a + b, 0);
      let cursor =
        align === 'left' ? textLeft : align === 'right' ? textLeft + textW - total : textLeft + textW / 2 - total / 2;
      const y = boxTop + padY + lineH * (li + 0.5);
      chars.forEach((ch, k) => {
        glyphs.push({ ch, x: cursor + widths[k] / 2, y, seed: ch.charCodeAt(0) + li * 31 + k * 17 });
        cursor += widths[k];
      });
    });
  }

  ctx.textAlign = 'center';
  for (const g of glyphs) {
    const paint = () => {
      if (strokeW > 0) {
        ctx.strokeStyle = spec.strokeColor;
        ctx.lineWidth = strokeW * 2;
        ctx.strokeText(g.ch, 0, 0);
      }
      ctx.fillStyle = fill;
      ctx.fillText(g.ch, 0, 0);
    };
    if (spec.wobble) {
      const angle = Math.sin(g.seed) * 0.07;
      const dy = Math.sin(g.seed * 1.7) * size * 0.035;
      ctx.save();
      ctx.translate(g.x, g.y + dy);
      ctx.rotate(angle);
      paint();
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(g.x, g.y);
      paint();
      ctx.restore();
    }
  }

  if (tilt) ctx.restore();
  return out;
}
