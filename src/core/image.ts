import type { Adjust } from './types';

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

/** 纯色背景抠图：从四角出发做洪水填充，容差内的像素变透明 */
export function cutoutBackground(src: HTMLCanvasElement, tolerance = 34): HTMLCanvasElement {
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

  ctx.putImageData(img, 0, 0);
  return out;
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
