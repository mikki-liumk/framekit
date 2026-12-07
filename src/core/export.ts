import { zipSync } from 'fflate';
import { grabFrame, grabSquare, seekTo } from './video';
import {
  addOutline,
  addText,
  applyAdjust,
  styleImage,
  canvasToBlob,
  centerSquare,
  coverResize,
  cutoutBackground,
  makeBanner,
} from './image';
import { renderGif } from './gif';
import { ensureTextFont } from './text';
import type { AssetSpec, PlatformProfile } from './platforms';
import type { Adjust, Crop, ExportOptions, Frame, FrameLook } from './types';

export interface CopyInfo {
  title: string;
  intro: string;
  copyright: string;
  meanings: string[];
}

export interface ExportedFile {
  path: string;
  blob: Blob;
  spec: AssetSpec | null;
  ok: boolean;
  issues: string[];
  /** 实际像素尺寸，方便核对 */
  w: number;
  h: number;
  kind: 'sticker' | 'banner' | 'cover' | 'icon' | 'original';
}

export interface ExportResult {
  files: ExportedFile[];
  zip: Blob;
  zipName: string;
  report: string;
  /** 整包层面的问题：张数、文案、含义词 */
  packIssues: string[];
  /** 导出后改了设置，结果还在但已经过期 */
  stale?: boolean;
  /** 处理过程中的降级提示，比如风格推理失败回退原图 */
  warnings?: string[];
}

export interface ExportProgress {
  done: number;
  total: number;
  label: string;
  /** 按当前速度估算的剩余秒数 */
  etaSec?: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

// ---------- 风格结果缓存 ----------
// 同一帧、同风格、同取景/微调/尺寸的 AI 结果直接复用，改文案重导不用重新推理。
const styleCache = new Map<string, HTMLCanvasElement>();
let styleCacheBytes = 0;
const STYLE_CACHE_MAX_BYTES = 96 * 1024 * 1024;

function cloneCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
}

export function styleKey(
  video: HTMLVideoElement,
  time: number,
  opts: ExportOptions,
  crop: Crop | undefined,
  adj: Adjust | undefined,
  size: number,
): string {
  const cropKey = crop ? `${crop.cx.toFixed(4)},${crop.cy.toFixed(4)},${crop.side.toFixed(4)}` : '-';
  const adjKey = adj ? `${adj.brightness},${adj.contrast},${adj.flip ? 1 : 0}` : '-';
  return [
    video.src,
    time.toFixed(3),
    opts.style,
    opts.styleStrength,
    cropKey,
    adjKey,
    size,
    opts.cutout ? 1 : 0,
  ].join('|');
}

export function readStyleCache(key: string): HTMLCanvasElement | null {
  const hit = styleCache.get(key);
  if (!hit) return null;
  // LRU：命中后移到队尾
  styleCache.delete(key);
  styleCache.set(key, hit);
  return cloneCanvas(hit);
}

export function writeStyleCache(key: string, c: HTMLCanvasElement) {
  const bytes = c.width * c.height * 4;
  if (bytes > STYLE_CACHE_MAX_BYTES / 4) return;
  if (styleCache.has(key)) {
    const old = styleCache.get(key)!;
    styleCacheBytes -= old.width * old.height * 4;
    styleCache.delete(key);
  }
  styleCache.set(key, cloneCanvas(c));
  styleCacheBytes += bytes;
  while (styleCacheBytes > STYLE_CACHE_MAX_BYTES || styleCache.size > 40) {
    const oldest = styleCache.keys().next().value as string;
    const evicted = styleCache.get(oldest)!;
    styleCacheBytes -= evicted.width * evicted.height * 4;
    styleCache.delete(oldest);
  }
}

export interface CropResult {
  canvas: HTMLCanvasElement;
  /** 抠图去掉的画面比例，用来提示是否误伤主体 */
  removed: number;
}

/**
 * 按取景框从原分辨率截正方形；没有取景框时退回自动居中裁切。
 * 导出与整套预览共用同一套裁切参数，保证预览和成品一致。
 */
export function cropSquare(
  video: HTMLVideoElement,
  crop: Crop | undefined,
  outSize: number,
  autoCutout: boolean,
  work: number,
  adj?: Adjust,
): CropResult {
  if (crop) {
    const vw = video.videoWidth || 1;
    const vh = video.videoHeight || 1;
    const side = Math.max(16, crop.side * Math.min(vw, vh));
    const x = Math.min(Math.max(crop.cx * vw, side / 2), vw - side / 2);
    const y = Math.min(Math.max(crop.cy * vh, side / 2), vh - side / 2);
    let c = grabSquare(video, x, y, side, outSize);
    let removed = 0;
    if (autoCutout) {
      const r = cutoutBackground(c, 30);
      c = r.canvas;
      removed = r.removed;
    }
    return { canvas: adj ? applyAdjust(c, adj) : c, removed };
  }
  let c = grabFrame(video, work, work);
  let removed = 0;
  if (autoCutout) {
    const r = cutoutBackground(c, 30);
    c = r.canvas;
    removed = r.removed;
  }
  c = centerSquare(c, outSize);
  return { canvas: adj ? applyAdjust(c, adj) : c, removed };
}

function checkFile(blob: Blob, w: number, h: number, spec: AssetSpec): string[] {
  const issues: string[] = [];
  const kb = blob.size / 1024;
  if (kb > spec.maxKB) issues.push(`体积 ${kb.toFixed(0)}KB 超过 ${spec.maxKB}KB`);
  const type = blob.type.includes('gif') ? 'GIF' : blob.type.includes('jpeg') ? 'JPG' : 'PNG';
  if (!spec.formats.includes(type)) issues.push(`格式 ${type} 不在允许范围`);
  if (spec.sizeRange) {
    const [min, max] = spec.sizeRange;
    if (w !== h || w < min || w > max) issues.push(`尺寸 ${w}×${h}，应为 ${min}～${max} 的正方形`);
  } else if (w !== spec.width || h !== spec.height) {
    issues.push(`尺寸 ${w}×${h}，应为 ${spec.width}×${spec.height}`);
  }
  return issues;
}

/** 统计透明像素占比，用来判断封面是否真的抠干净 */
function alphaStats(c: HTMLCanvasElement): number {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 0;
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 16) clear++;
  return clear / (data.length / 4);
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${pad(m)}:${pad(s)}.${pad(cs)}`;
}

export async function buildPackage(
  video: HTMLVideoElement,
  frames: Frame[],
  opts: ExportOptions,
  profile: PlatformProfile,
  copy: CopyInfo,
  onProgress: (p: ExportProgress) => void,
  crops: Record<number, Crop> = {},
  isCancelled?: () => boolean,
  adjust: Record<number, Adjust> = {},
  texts: Record<number, string> = {},
  looks: Record<number, FrameLook> = {},
): Promise<ExportResult> {
  const selected = frames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time);
  if (selected.length === 0) throw new Error('还没有选中任何帧');
  // 画布不等 webfont，先把文字字体准备好
  if (opts.text.enabled) await ensureTextFont(opts.text.font);

  const total = selected.length + 3 + (opts.exportOriginals ? selected.length : 0);
  let done = 0;
  const files: ExportedFile[] = [];
  const stickerSpec = profile.assets.find((a) => a.key === 'sticker')!;
  const renderSize = opts.platform === 'wechat' ? 240 : Math.max(240, Math.min(1000, opts.stickerSize));
  const workSize = Math.min(960, Math.max(renderSize * 2, 480));

  const getAdjust = (id: number): Adjust | undefined => adjust[id];
  /** 最近一次抠图去掉的画面比例，用来提示是否误伤主体 */
  let lastCutoutRemoved = 0;

  // 风格推理失败时整包不中断：回退原图并记一条提示，后续帧不再重试
  const styleWarnings = new Set<string>();
  let styleBroken = false;
  async function safeStyle(c: HTMLCanvasElement, key: string, o: ExportOptions = opts) {
    const cached = readStyleCache(key);
    if (cached) return cached;
    if (styleBroken) return c;
    try {
      const out = await styleImage(c, o.style, o.styleStrength);
      writeStyleCache(key, out);
      return out;
    } catch (e) {
      styleBroken = true;
      styleWarnings.add(`风格处理失败，已回退原图：${(e as Error).message || '未知错误'}`);
      return c;
    }
  }

  /** 按取景框从原分辨率截正方形；没有取景框时退回自动居中裁切 */
  function squareFromCrop(
    crop: Crop | undefined,
    outSize: number,
    autoCutout: boolean,
    work = workSize,
    adj?: Adjust,
  ): HTMLCanvasElement {
    const r = cropSquare(video, crop, outSize, autoCutout, work, adj);
    lastCutoutRemoved = r.removed;
    return r.canvas;
  }

  for (let i = 0; i < selected.length; i++) {
    if (isCancelled?.()) throw new Error('已取消导出');
    const frame = selected[i];
    const index = pad(i + 1);
    // 单帧可以单独设画风/抠图/描边，批量加工时作为例外保留
    const look = looks[frame.id];
    const o: ExportOptions = look ? { ...opts, ...look } : opts;
    onProgress({ done, total, label: `渲染表情 ${index} / ${selected.length}` });

    await seekTo(video, frame.time);
    let blob: Blob;
    if (opts.animated) {
      // 动态 GIF 同样按取景框裁切，并支持抠图与描边
      const gif = await renderGif(
        renderSize,
        opts.gifDuration,
        frame.time,
        stickerSpec.maxKB,
        async (t, size) => {
          if (isCancelled?.()) throw new Error('已取消导出');
          await seekTo(video, t);
          let c = squareFromCrop(
            crops[frame.id],
            size,
            o.cutout,
            Math.max(size * 2, 240),
            getAdjust(frame.id),
          );
          c = await safeStyle(c, styleKey(video, t, o, crops[frame.id], getAdjust(frame.id), c.width), o);
          if (o.outline > 0) c = addOutline(c, o.outline, '#ffffff');
          if (opts.text.enabled) c = addText(c, opts.text, texts[frame.id]);
          return c;
        },
        (d, tot) => onProgress({ done, total, label: `渲染 GIF ${index} · ${d}/${tot}` }),
      );
      blob = gif.blob;
      files.push({
        path: `${index}.gif`,
        blob,
        spec: stickerSpec,
        ok: blob.size / 1024 <= stickerSpec.maxKB,
        issues: blob.size / 1024 <= stickerSpec.maxKB ? [] : [`体积 ${(blob.size / 1024).toFixed(0)}KB 超过上限`],
        w: renderSize,
        h: renderSize,
        kind: 'sticker',
      });
    } else {
      let canvas = squareFromCrop(crops[frame.id], renderSize, o.cutout, workSize, getAdjust(frame.id));
      canvas = await safeStyle(
        canvas,
        styleKey(video, frame.time, o, crops[frame.id], getAdjust(frame.id), canvas.width),
        o,
      );
      // 描边在最终尺寸上做，避免在大画布上做形态学膨胀导致卡顿
      if (o.outline > 0) canvas = addOutline(canvas, o.outline, '#ffffff');
      // 文字最后画，保证清晰、不被风格处理糊掉
      if (opts.text.enabled) canvas = addText(canvas, opts.text, texts[frame.id]);
      blob = await canvasToBlob(canvas, 'image/png');
      const issues = checkFile(blob, renderSize, renderSize, stickerSpec);
      if (o.cutout && lastCutoutRemoved > 0.7) {
        issues.push('抠图去掉了大半画面，可能误伤主体，建议关掉抠图或手动取景');
      }
      files.push({
        path: `${index}.png`,
        blob,
        spec: stickerSpec,
        ok: issues.length === 0,
        issues,
        w: renderSize,
        h: renderSize,
        kind: 'sticker',
      });
    }
    done++;

    if (opts.exportOriginals) {
      await seekTo(video, frame.time);
      const origin = grabFrame(video, video.videoWidth, video.videoHeight);
      const ob = await canvasToBlob(origin, 'image/png');
      files.push({
        path: `originals/${formatTime(frame.time).replace(/[:.]/g, '-')}.png`,
        blob: ob,
        spec: null,
        ok: true,
        issues: [],
        w: video.videoWidth,
        h: video.videoHeight,
        kind: 'original',
      });
      done++;
    }
  }

  // 封面
  const coverSpec = profile.assets.find((a) => a.key === 'cover');
  if (coverSpec) {
    if (isCancelled?.()) throw new Error('已取消导出');
    onProgress({ done, total, label: '生成封面' });
    const src = selected.find((f) => f.id === opts.coverFrameId) ?? selected[0];
    await seekTo(video, src.time);
    const coverCut = opts.coverCutout;
    const coverSrc = squareFromCrop(crops[src.id], coverSpec.width, coverCut, workSize, getAdjust(src.id));
    const c = await safeStyle(
      coverSrc,
      styleKey(video, src.time, opts, crops[src.id], getAdjust(src.id), coverSrc.width),
    );
    const blob = await canvasToBlob(c, 'image/png');
    const issues = checkFile(blob, coverSpec.width, coverSpec.height, coverSpec);
    if (!coverCut) issues.push('未抠图，封面要求透明底');
    else {
      const clear = alphaStats(c);
      if (clear < 0.02) issues.push('抠图几乎没去掉背景，封面可能不是透明底');
      if (clear > 0.9 || lastCutoutRemoved > 0.7) issues.push('抠图把画面几乎全去掉了，换一张对比明显的画面');
    }
    files.push({
      path: 'cover.png',
      blob,
      spec: coverSpec,
      ok: issues.length === 0,
      issues,
      w: coverSpec.width,
      h: coverSpec.height,
      kind: 'cover',
    });
    done++;
  }

  // 横幅
  const bannerSpec = profile.assets.find((a) => a.key === 'banner');
  if (bannerSpec) {
    if (isCancelled?.()) throw new Error('已取消导出');
    onProgress({ done, total, label: '生成详情页横幅' });
    const src = selected.find((f) => f.id === opts.bannerFrameId) ?? selected[0];
    await seekTo(video, src.time);
    const full = grabFrame(video, video.videoWidth, video.videoHeight);
    const bannerSrc = makeBanner(full, bannerSpec.width, bannerSpec.height);
    const banner = await safeStyle(
      bannerSrc,
      styleKey(video, src.time, opts, crops[src.id], getAdjust(src.id), bannerSrc.width) + '|banner',
    );
    const blob = await canvasToBlob(banner, 'image/png');
    const issues = checkFile(blob, bannerSpec.width, bannerSpec.height, bannerSpec);
    files.push({
      path: 'banner.png',
      blob,
      spec: bannerSpec,
      ok: issues.length === 0,
      issues,
      w: bannerSpec.width,
      h: bannerSpec.height,
      kind: 'banner',
    });
    done++;
  }

  // 聊天图标
  const iconSpec = profile.assets.find((a) => a.key === 'icon');
  if (iconSpec) {
    onProgress({ done, total, label: '生成聊天图标' });
    const cover = files.find((f) => f.kind === 'cover');
    if (cover) {
      const bitmap = await createImageBitmap(cover.blob);
      const tmp = document.createElement('canvas');
      tmp.width = bitmap.width;
      tmp.height = bitmap.height;
      tmp.getContext('2d')!.drawImage(bitmap, 0, 0);
      const icon = coverResize(tmp, iconSpec.width, iconSpec.height);
      const blob = await canvasToBlob(icon, 'image/png');
      const issues = checkFile(blob, iconSpec.width, iconSpec.height, iconSpec);
      if (!opts.cutout) issues.push('未抠图，图标要求透明底');
      files.push({
        path: 'icon.png',
        blob,
        spec: iconSpec,
        ok: issues.length === 0,
        issues,
        w: iconSpec.width,
        h: iconSpec.height,
        kind: 'icon',
      });
    }
    done++;
  }

  const packIssues: string[] = [];
  if (profile.countRange) {
    const [lo, hi] = profile.countRange;
    if (selected.length < lo || selected.length > hi) {
      packIssues.push(`数量 ${selected.length} 张，平台要求 ${lo}～${hi} 张`);
    }
  } else if (!profile.counts.includes(selected.length)) {
    packIssues.push(`数量 ${selected.length} 张，平台只接受 ${profile.counts.join(' / ')} 张`);
  }
  const meanings = copy.meanings.filter(Boolean);
  if (meanings.length < selected.length) {
    packIssues.push(`含义词 ${meanings.length} 个，少于 ${selected.length} 张`);
  }
  const tooLong = meanings.find((m) => m.length > profile.copy.meaning);
  if (tooLong) packIssues.push(`含义词「${tooLong}」超过 ${profile.copy.meaning} 字`);
  if (!copy.title.trim()) packIssues.push('还没填表情名称');
  if (!copy.copyright.trim()) packIssues.push('还没填版权信息');

  const report = buildReport(selected, files, profile, copy, opts, packIssues, [...styleWarnings]);
  files.push({
    path: '投稿信息.md',
    blob: new Blob([report], { type: 'text/markdown' }),
    spec: null,
    ok: true,
    issues: [],
    w: 0,
    h: 0,
    kind: 'original',
  });
  files.push({
    path: 'manifest.csv',
    blob: new Blob([buildCsv(selected, files)], { type: 'text/csv' }),
    spec: null,
    ok: true,
    issues: [],
    w: 0,
    h: 0,
    kind: 'original',
  });

  onProgress({ done: total, total, label: '打包中' });
  const entries: Record<string, Uint8Array> = {};
  for (const f of files) {
    entries[`${profile.name}/${f.path}`] = new Uint8Array(await f.blob.arrayBuffer());
  }
  const zipped = zipSync(entries, { level: 0 });
  const zip = new Blob([zipped], { type: 'application/zip' });

  return {
    files,
    zip,
    zipName: `${profile.id}-sticker-pack-${selected.length}.zip`,
    report,
    packIssues,
    warnings: [...styleWarnings],
  };
}

function buildCsv(selected: Frame[], files: ExportedFile[]): string {
  const lines = ['文件名,时间码,质量分,状态'];
  const stickers = files.filter((f) => f.kind === 'sticker');
  stickers.forEach((f, i) => {
    const frame = selected[i];
    lines.push(`${f.path},${formatTime(frame.time)},${frame.score},${f.ok ? '通过' : f.issues.join('；')}`);
  });
  return lines.join('\n');
}

function buildReport(
  selected: Frame[],
  files: ExportedFile[],
  profile: PlatformProfile,
  copy: CopyInfo,
  opts: ExportOptions,
  packIssues: string[] = [],
  warnings: string[] = [],
): string {
  const bad = files.filter((f) => !f.ok);
  const lines: string[] = [];
  lines.push(`# ${copy.title || '未命名表情包'} · 投稿信息`);
  lines.push('');
  lines.push(`平台：${profile.name}`);
  lines.push(`表情数量：${selected.length} 张（${opts.animated ? '动态 GIF' : '静态 PNG'}）`);
  lines.push('');
  lines.push('## 文案');
  lines.push('');
  lines.push(`- 表情名称：${copy.title || '（待填写）'}　上限 ${profile.copy.title} 字`);
  lines.push(`- 表情介绍：${copy.intro || '（待填写）'}　上限 ${profile.copy.intro} 字`);
  lines.push(`- 版权信息：${copy.copyright || '（待填写）'}　上限 ${profile.copy.copyright} 字`);
  lines.push('');
  lines.push('| # | 时间码 | 质量分 | 含义词 |');
  lines.push('|---|---|---|---|');
  selected.forEach((f, i) => {
    lines.push(`| ${pad(i + 1)} | ${formatTime(f.time)} | ${f.score} | ${copy.meanings[i] || ''} |`);
  });
  lines.push('');
  lines.push('## 合规检查');
  lines.push('');
  if (bad.length === 0 && packIssues.length === 0) {
    lines.push('全部素材通过检查。');
  } else {
    for (const f of bad) lines.push(`- ${f.path}：${f.issues.join('；')}`);
    for (const p of packIssues) lines.push(`- 整包：${p}`);
  }
  if (warnings.length > 0) {
    lines.push('');
    lines.push('## 处理提示');
    lines.push('');
    for (const w of warnings) lines.push(`- ${w}`);
  }
  lines.push('');
  lines.push('## 平台规范要点');
  lines.push('');
  for (const a of profile.assets) {
    lines.push(`- ${a.label}：${a.width}×${a.height}，≤${a.maxKB}KB，${a.formats.join('/')}${a.transparent ? '，透明底' : ''}。${a.note}`);
  }
  lines.push('');
  lines.push('> 规范会变，投稿前请以平台当前页面为准。');
  return lines.join('\n');
}
