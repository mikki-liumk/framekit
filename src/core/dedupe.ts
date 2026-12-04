/** 差值哈希：缩到 9×8 灰度，比较相邻像素，得到 64 位签名 */
export function dhash(canvas: HTMLCanvasElement): string {
  const w = 9;
  const h = 8;
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  let bits = '';
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      const j = (y * w + x + 1) * 4;
      const a = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const b = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
      bits += a > b ? '1' : '0';
    }
  }
  return bits;
}

export function hamming(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

/** 两张图是否几乎一样 */
export function isDuplicate(a: string, b: string, threshold = 6): boolean {
  return hamming(a, b) <= threshold;
}
