import type { Adjust } from './types';

export type Style = 'original' | 'comic' | 'halftone';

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

/** 导出风格：原图直出、漫画（平滑分色 + 细描边）、网点漫画 */
export function applyStyle(src: HTMLCanvasElement, style: Style, strength = 60): HTMLCanvasElement {
  if (style === 'original') return src;
  const w = src.width;
  const h = src.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  const t = Math.min(1, Math.max(0, strength / 100));

  if (style === 'comic') {
    // 先稍微降噪，避免分色后出现斑点
    ctx.filter = 'saturate(1.45) contrast(1.06) brightness(1.02)';
    ctx.drawImage(src, 0, 0);
    ctx.filter = 'none';
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;

    // 分色：强度越高层数越少，色块越明显
    const levels = Math.round(10 - 6 * t);
    const step = 255 / (levels - 1);
    for (let i = 0; i < d.length; i += 4) {
      for (let k = 0; k < 3; k++) d[i + k] = Math.round(d[i + k] / step) * step;
    }

    // 描边：只在明显轮廓处压暗，强度越高线越粗
    const gray = new Float32Array(w * h);
    for (let p = 0, i = 0; i < gray.length; i++, p += 4) {
      gray[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    }
    const threshold = 70 - 34 * t;
    const darken = 120 + 60 * t;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = gray[i + 1] - gray[i - 1];
        const gy = gray[i + w] - gray[i - w];
        if (Math.abs(gx) + Math.abs(gy) > threshold) {
          const p = i * 4;
          d[p] = Math.max(0, d[p] - darken);
          d[p + 1] = Math.max(0, d[p + 1] - darken);
          d[p + 2] = Math.max(0, d[p + 2] - darken);
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  // 网点漫画：用圆点大小表现明暗，强度控制网点粗细
  const base = document.createElement('canvas');
  base.width = w;
  base.height = h;
  const bctx = base.getContext('2d', { willReadFrequently: true })!;
  bctx.filter = 'grayscale(1) contrast(1.08)';
  bctx.drawImage(src, 0, 0);
  const data = bctx.getImageData(0, 0, w, h).data;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#141210';
  const cell = Math.round(3 + 3 * t);
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < w; x += cell) {
      let sum = 0;
      let n = 0;
      for (let yy = y; yy < Math.min(y + cell, h); yy++) {
        for (let xx = x; xx < Math.min(x + cell, w); xx++) {
          const p = (yy * w + xx) * 4;
          sum += 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
          n++;
        }
      }
      const lum = sum / n / 255;
      const r = (1 - lum) * cell * 0.72;
      if (r > 0.35) {
        ctx.beginPath();
        ctx.arc(x + cell / 2, y + cell / 2, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // 保留原图的透明区域
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return out;
}
