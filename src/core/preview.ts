import { grabFrame, seekTo } from './video';
import { addOutline, addText, coverResize, makeBanner, styleImage } from './image';
import { ensureTextFont } from './text';
import { cropSquare, readStyleCache, styleKey, writeStyleCache } from './export';
import { PROFILES } from './platforms';
import type { Adjust, Crop, ExportOptions, Frame, FrameLook } from './types';

export interface PreviewProgress {
  done: number;
  total: number;
  label: string;
}

export interface StickerPreview {
  id: number;
  time: number;
  /** PNG dataURL，尺寸与导出主图一致 */
  url: string;
  size: number;
  gif: boolean;
}

export interface AssetPreview {
  cover: string | null;
  icon: string | null;
  banner: string | null;
}

export interface PreviewResult {
  stickers: StickerPreview[];
  assets: AssetPreview;
  warnings: string[];
}

// ---------- 预览底图缓存 ----------
// 底图 = 裁切 + 抠图 + 画风 + 描边，不含文字。改文案时只重画文字，不重新跑画风。
const baseCache = new Map<string, HTMLCanvasElement>();
const BASE_MAX = 48;

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
}

function readBase(key: string): HTMLCanvasElement | null {
  const hit = baseCache.get(key);
  if (!hit) return null;
  baseCache.delete(key);
  baseCache.set(key, hit);
  return cloneCanvas(hit);
}

function writeBase(key: string, c: HTMLCanvasElement) {
  if (baseCache.has(key)) baseCache.delete(key);
  baseCache.set(key, cloneCanvas(c));
  while (baseCache.size > BASE_MAX) {
    const oldest = baseCache.keys().next().value as string;
    baseCache.delete(oldest);
  }
}

/** 预览结束后清空，换视频时不留旧画布 */
export function clearPreviewCache() {
  baseCache.clear();
}

/** 导出主图尺寸，预览与导出一致才能复用风格缓存 */
export function previewSize(opts: ExportOptions): number {
  return opts.platform === 'wechat' ? 240 : Math.max(240, Math.min(1000, opts.stickerSize));
}

async function styledWithCache(
  video: HTMLVideoElement,
  time: number,
  opts: ExportOptions,
  crop: Crop | undefined,
  adj: Adjust | undefined,
  canvas: HTMLCanvasElement,
  warn: (msg: string) => void,
): Promise<HTMLCanvasElement> {
  const key = styleKey(video, time, opts, crop, adj, canvas.width);
  const hit = readStyleCache(key);
  if (hit) return hit;
  try {
    const out = await styleImage(canvas, opts.style, opts.styleStrength);
    writeStyleCache(key, out);
    return out;
  } catch (e) {
    warn(`风格处理失败，已回退原图：${(e as Error).message || '未知错误'}`);
    return canvas;
  }
}

/**
 * 按导出顺序渲染整套预览：主图（含文字）、封面、聊天图标、详情页横幅。
 * 复用导出的风格缓存与裁切逻辑，所以先预览再导出不会重复推理。
 */
export async function renderPreviews(
  video: HTMLVideoElement,
  frames: Frame[],
  opts: ExportOptions,
  crops: Record<number, Crop>,
  adjust: Record<number, Adjust>,
  texts: Record<number, string>,
  onProgress: (p: PreviewProgress) => void,
  isCancelled?: () => boolean,
  looks: Record<number, FrameLook> = {},
): Promise<PreviewResult> {
  const selected = frames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time);
  if (selected.length === 0) throw new Error('还没有选中任何帧');
  if (opts.text.enabled) await ensureTextFont(opts.text.font);

  const profile = PROFILES[opts.platform];
  const size = previewSize(opts);
  const work = Math.min(960, Math.max(size * 2, 480));
  const warnings = new Set<string>();
  const warn = (msg: string) => warnings.add(msg);
  let styleBroken = false;

  const coverSpec = profile.assets.find((a) => a.key === 'cover');
  const iconSpec = profile.assets.find((a) => a.key === 'icon');
  const bannerSpec = profile.assets.find((a) => a.key === 'banner');
  const total = selected.length + (coverSpec ? 1 : 0) + (bannerSpec ? 1 : 0);
  let done = 0;

  const stickers: StickerPreview[] = [];
  for (let i = 0; i < selected.length; i++) {
    if (isCancelled?.()) throw new Error('已取消预览');
    const frame = selected[i];
    onProgress({ done, total, label: `渲染预览 ${i + 1} / ${selected.length}` });
    const crop = crops[frame.id];
    const adj = adjust[frame.id];
    // 单帧可以单独设画风/抠图/描边，和导出保持同一套合并逻辑
    const o: ExportOptions = looks[frame.id] ? { ...opts, ...looks[frame.id] } : opts;
    const baseKey = `${styleKey(video, frame.time, o, crop, adj, size)}|o${o.outline}`;
    let base = readBase(baseKey);
    if (!base) {
      await seekTo(video, frame.time);
      let c = cropSquare(video, crop, size, o.cutout, work, adj).canvas;
      if (!styleBroken) {
        const before = warnings.size;
        const styled = await styledWithCache(video, frame.time, o, crop, adj, c, warn);
        if (warnings.size > before) styleBroken = true;
        c = styled;
      }
      if (o.outline > 0) c = addOutline(c, o.outline, '#ffffff');
      writeBase(baseKey, c);
      base = c;
    }
    const withText = opts.text.enabled ? addText(base, opts.text, texts[frame.id]) : base;
    stickers.push({
      id: frame.id,
      time: frame.time,
      url: withText.toDataURL('image/png'),
      size,
      gif: opts.animated,
    });
    done++;
  }

  const assets: AssetPreview = { cover: null, icon: null, banner: null };

  if (coverSpec && selected.length > 0) {
    if (isCancelled?.()) throw new Error('已取消预览');
    onProgress({ done, total, label: '生成封面预览' });
    const src = selected.find((f) => f.id === opts.coverFrameId) ?? selected[0];
    await seekTo(video, src.time);
    const coverOpts: ExportOptions = { ...opts, cutout: opts.coverCutout };
    const c0 = cropSquare(video, crops[src.id], coverSpec.width, opts.coverCutout, work, adjust[src.id]).canvas;
    const cover = await styledWithCache(video, src.time, coverOpts, crops[src.id], adjust[src.id], c0, warn);
    assets.cover = cover.toDataURL('image/png');
    if (iconSpec) assets.icon = coverResize(cover, iconSpec.width, iconSpec.height).toDataURL('image/png');
    done++;
  }

  if (bannerSpec && selected.length > 0) {
    if (isCancelled?.()) throw new Error('已取消预览');
    onProgress({ done, total, label: '生成横幅预览' });
    const src = selected.find((f) => f.id === opts.bannerFrameId) ?? selected[0];
    await seekTo(video, src.time);
    const full = grabFrame(video, video.videoWidth, video.videoHeight);
    const b0 = makeBanner(full, bannerSpec.width, bannerSpec.height);
    const key = styleKey(video, src.time, opts, crops[src.id], adjust[src.id], b0.width) + '|banner';
    let banner: HTMLCanvasElement;
    const cachedBanner = readStyleCache(key);
    if (cachedBanner) banner = cachedBanner;
    else {
      try {
        banner = await styleImage(b0, opts.style, opts.styleStrength);
        writeStyleCache(key, banner);
      } catch (e) {
        warn(`横幅风格处理失败，已回退原图：${(e as Error).message || '未知错误'}`);
        banner = b0;
      }
    }
    assets.banner = banner.toDataURL('image/png');
    done++;
  }

  return { stickers, assets, warnings: [...warnings] };
}
