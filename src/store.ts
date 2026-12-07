import { create } from 'zustand';
import { openVideo } from './core/video';
import { extractFrames } from './core/extract';
import { recommend } from './core/select';
import { buildPackage, type CopyInfo, type ExportResult } from './core/export';

/** 设置变了，保留上一次导出结果但标成过期，用户不用重新导一次才能拿到旧包 */
const markStale = (r: ExportResult | null): ExportResult | null => (r ? { ...r, stale: true } : null);
import { PROFILES } from './core/platforms';
import { clearSession, loadSession, saveSession, type Session } from './core/session';
import type { Adjust, Crop, ExtractOptions, ExportOptions, Frame, FrameLook, Strategy, VideoInfo } from './core/types';

let videoEl: HTMLVideoElement | null = null;
let sourceFile: Blob | null = null;
let abort: AbortController | null = null;
let exportAbort: { aborted: boolean } | null = null;

export function getVideo(): HTMLVideoElement | null {
  return videoEl;
}

/** 把用户手动改过的帧覆盖到新一轮推荐结果上 */
function applyManual(frames: Frame[], manual: Record<number, boolean>): Frame[] {
  return frames.map((f) => {
    const m = manual[f.id];
    if (m === undefined) return f;
    return m ? { ...f, selected: true, excluded: false } : { ...f, selected: false };
  });
}

export type Filter = 'all' | 'pick' | 'unselected' | 'kept';

/** 只留下和全局设置不同的字段，单帧例外才会显式存在 */
function compactLook(g: Omit<ExportOptions, 'platform'>, look: FrameLook): FrameLook | null {
  const out: FrameLook = {};
  if (look.style !== undefined && look.style !== g.style) out.style = look.style;
  if (look.styleStrength !== undefined && look.styleStrength !== g.styleStrength) {
    out.styleStrength = look.styleStrength;
  }
  if (look.cutout !== undefined && look.cutout !== g.cutout) out.cutout = look.cutout;
  if (look.outline !== undefined && look.outline !== g.outline) out.outline = look.outline;
  return Object.keys(out).length ? out : null;
}

interface State {
  stage: 'import' | 'settings' | 'work';
  info: VideoInfo | null;
  loading: boolean;
  error: string | null;
  /** 上次没做完的现场 */
  saved: Session | null;

  base: Frame[];
  frames: Frame[];
  /** 用户手动改过的帧：true 选中，false 取消，重算推荐时以此为准 */
  manual: Record<number, boolean>;
  target: number;
  platform: 'wechat' | 'douyin';
  filter: Filter;
  activeId: number | null;
  sorting: 'time' | 'score';

  extract: ExtractOptions;
  progress: { done: number; total: number; label: string; etaSec?: number } | null;
  crops: Record<number, Crop>;
  adjust: Record<number, Adjust>;
  /** 单帧文字覆盖：没填就沿用全局文字 */
  texts: Record<number, string>;
  /** 单帧画风/抠图/描边例外：没写的字段沿用全局设置 */
  looks: Record<number, FrameLook>;

  exportOptions: Omit<ExportOptions, 'platform'>;
  copy: CopyInfo;
  exporting: boolean;
  result: ExportResult | null;

  importFile: (file: File) => Promise<void>;
  checkSaved: () => Promise<void>;
  resumeSaved: () => Promise<void>;
  discardSaved: () => Promise<void>;
  reset: () => void;
  patchExtract: (p: Partial<ExtractOptions>) => void;
  startExtract: () => Promise<void>;
  setTarget: (n: number) => void;
  setPlatform: (p: 'wechat' | 'douyin') => void;
  setFilter: (f: Filter) => void;
  setSorting: (s: 'time' | 'score') => void;
  setActive: (id: number | null) => void;
  toggleSelect: (id: number) => void;
  toggleExclude: (id: number) => void;
  adoptAll: () => void;
  clearSelection: () => void;
  cancelExport: () => void;
  patchExport: (p: Partial<State['exportOptions']>) => void;
  setCrop: (id: number, crop: Crop | null) => void;
  setAdjust: (id: number, adj: Adjust | null) => void;
  setFrameText: (id: number, text: string) => void;
  setFrameLook: (id: number, patch: FrameLook) => void;
  applyLookToFrames: (ids: number[], look: FrameLook, overwrite: boolean) => number;
  clearFrameLooks: (ids: number[]) => void;
  patchCopy: (p: Partial<CopyInfo>) => void;
  fillCopy: () => void;
  runExport: () => Promise<void>;
  cancelExtract: () => void;
}

/** 默认原图直出，不抠图、不描边，封面单独保留透明底 */
const DEFAULT_EXPORT_OPTIONS: Omit<ExportOptions, 'platform'> = {
  style: 'original',
  styleStrength: 60,
  stickerSize: 240,
  animated: false,
  gifDuration: 0.8,
  cutout: false,
  coverCutout: true,
  outline: 0,
  coverFrameId: null,
  bannerFrameId: null,
  exportOriginals: false,
  text: {
    enabled: false,
    content: '',
    size: 30,
    color: '#ffffff',
    stroke: 3,
    strokeColor: '#14120e',
    position: 'bottom',
    preset: 'classic',
    font: 'sans',
    bg: 'none',
    bgColor: 'rgba(18,16,12,0.72)',
    shadow: 0,
    wobble: false,
    vertical: false,
    gradient: false,
    color2: '#ffe24a',
    sticker: false,
    stickerColor: '#ffffff',
  },
};

const MEANINGS = [
  '开心', '无语', '震惊', '疑惑', '笑哭', '加油', '晚安', '点赞',
  '叹气', '得意', '委屈', '期待', '告辞', '收到', '拒绝', '害羞',
  '暴怒', '撒娇', '打call', '躺平', '困惑', '破防', '稳住', '离谱',
];

const UI_STYLES = [
  'original',
  'animeFace',
  'animeSoft',
  'animeVivid',
  'animeWarm',
  'animeCool',
  'animeFilm',
  'comic',
  'halftone',
];

/** 老会话里可能存着已下线的风格，统一退回原图 */
function sanitizeStyle(style?: string): State['exportOptions']['style'] {
  return (style && UI_STYLES.includes(style) ? style : 'original') as State['exportOptions']['style'];
}

export const useStore = create<State>((set, get) => ({
  stage: 'import',
  info: null,
  loading: false,
  error: null,
  saved: null,

  base: [],
  frames: [],
  manual: {},
  target: 16,
  platform: 'wechat',
  filter: 'all',
  activeId: null,
  sorting: 'time',

  extract: {
    strategy: 'interval' as Strategy,
    count: 60,
    every: 1,
    start: 0,
    end: 10,
    fps: 2,
    sceneThreshold: 0.18,
  },
  progress: null,
  crops: {},
  adjust: {},
  texts: {},
  looks: {},

  exportOptions: { ...DEFAULT_EXPORT_OPTIONS },
  copy: { title: '', intro: '', copyright: '', meanings: [] },
  exporting: false,
  result: null,

  importFile: async (file) => {
    set({ loading: true, error: null });
    try {
      if (videoEl) {
        URL.revokeObjectURL(videoEl.src);
        videoEl = null;
      }
      const v = await openVideo(file);
      videoEl = v;
      sourceFile = file;
      videoDirty = true;
      set({
        loading: false,
        stage: 'settings',
        info: {
          duration: v.duration,
          width: v.videoWidth,
          height: v.videoHeight,
          fileName: file.name,
          url: v.src,
        },
        extract: { ...get().extract, end: Math.min(v.duration, 10) },
      });
    } catch (e) {
      set({ loading: false, error: (e as Error).message });
    }
  },

  reset: () => {
    const s = get();
    // 回首页前先把现场落盘，首页「接着做」才能立刻找到
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const keep =
      s.stage !== 'import' && s.frames.length > 0 && sourceFile
        ? saveSession({
            savedAt: Date.now(),
            fileName: s.info?.fileName ?? '',
            fileSize: sourceFile.size,
            video: sourceFile,
            info: s.info ? { ...s.info, url: '' } : { duration: 0, width: 0, height: 0, fileName: '', url: '' },
            frames: s.frames,
            manual: s.manual,
            crops: s.crops,
            adjust: s.adjust,
            texts: s.texts,
            looks: s.looks,
            copy: s.copy,
            exportOptions: s.exportOptions,
            target: s.target,
            platform: s.platform,
            stage: 'work',
          }).catch(() => undefined)
        : Promise.resolve();
    abort?.abort();
    if (videoEl) URL.revokeObjectURL(videoEl.src);
    videoEl = null;
    sourceFile = null;
    set({
      stage: 'import',
      info: null,
      base: [],
      frames: [],
      manual: {},
      result: null,
      error: null,
      progress: null,
      crops: {},
      adjust: {},
      texts: {},
      looks: {},
      activeId: null,
      copy: { title: '', intro: '', copyright: '', meanings: [] },
    });
    void keep.then(() => get().checkSaved());
  },

  checkSaved: async () => {
    const saved = await loadSession();
    if (saved) set({ saved });
  },

  resumeSaved: async () => {
    const saved = get().saved;
    if (!saved) return;
    if (!saved.video) {
      set({ error: '上次的视频文件太大没有保存，请重新导入同一个视频，再继续挑选。' });
      return;
    }
    set({ loading: true, error: null });
    try {
      const v = await openVideo(saved.video);
      videoEl = v;
      sourceFile = saved.video;
      set({
        loading: false,
        stage: saved.stage,
        info: { ...saved.info, url: v.src },
        base: saved.frames,
        frames: saved.frames,
        manual: saved.manual,
        crops: saved.crops,
        adjust: saved.adjust ?? {},
        texts: saved.texts ?? {},
        looks: saved.looks ?? {},
        copy: saved.copy,
        exportOptions: {
          ...DEFAULT_EXPORT_OPTIONS,
          ...saved.exportOptions,
          // 老会话里没有竖排/渐变/贴纸这些字段，补上默认值
          text: { ...DEFAULT_EXPORT_OPTIONS.text, ...(saved.exportOptions?.text ?? {}) },
          style: sanitizeStyle(saved.exportOptions?.style),
        },
        target: saved.target,
        platform: saved.platform,
        activeId: saved.frames.find((f) => f.selected)?.id ?? saved.frames[0]?.id ?? null,
        saved: null,
        result: null,
      });
    } catch (e) {
      set({ loading: false, error: (e as Error).message });
    }
  },

  discardSaved: async () => {
    await clearSession();
    set({ saved: null });
  },

  patchExtract: (p) => set({ extract: { ...get().extract, ...p } }),
  cancelExtract: () => {
    abort?.abort();
  },

  startExtract: async () => {
    const v = videoEl;
    if (!v) return;
    abort = new AbortController();
    const signal = abort.signal;
    set({ progress: { done: 0, total: 1, label: '扫描画面' }, error: null });
    try {
      const frames = await extractFrames(
        v,
        get().extract,
        (p) =>
          set({
            progress: {
              done: p.done,
              total: p.total,
              label: p.phase === 'scan' ? '扫描场景切换点' : `分析第 ${p.done} / ${p.total} 帧`,
            },
          }),
        signal,
      );
      if (signal.aborted) {
        set({ progress: null });
        return;
      }
      if (frames.length === 0) {
        set({ progress: null, error: '这一轮没有抽到帧，换个策略或区间再试。' });
        return;
      }
      const { frames: ranked } = recommend(frames, get().target, v.duration);
      set({
        base: frames,
        frames: applyManual(ranked, {}),
        manual: {},
        stage: 'work',
        progress: null,
        activeId: ranked.find((f) => f.tier === 'pick')?.id ?? ranked[0]?.id ?? null,
        result: null,
      });
    } catch (e) {
      set({ progress: null, error: (e as Error).message });
    }
  },

  setTarget: (n) => {
    const v = videoEl;
    const base = get().base;
    if (!v || base.length === 0) {
      set({ target: n });
      return;
    }
    const { frames } = recommend(base, n, v.duration);
    set({ target: n, frames: applyManual(frames, get().manual), result: null });
  },

  setPlatform: (p) => {
    const profile = PROFILES[p];
    const target = get().target;
    const legal = profile.countRange
      ? target >= profile.countRange[0] && target <= profile.countRange[1]
      : profile.counts.includes(target);
    set({
      platform: p,
      target: legal ? target : profile.counts[1] ?? profile.counts[0],
      exportOptions: { ...get().exportOptions, stickerSize: p === 'wechat' ? 240 : 480 },
      result: null,
    });
    if (!legal) get().setTarget(get().target);
  },

  setFilter: (f) => set({ filter: f }),
  setSorting: (s) => set({ sorting: s }),
  setActive: (id) => {
    set({ activeId: id });
    // 让左侧预览跟着跳到这一帧，方便判断前后动作
    if (id == null) return;
    const frame = get().frames.find((f) => f.id === id);
    const el = document.querySelector<HTMLVideoElement>('video.preview');
    if (frame && el) {
      try {
        el.currentTime = frame.time;
      } catch {
        /* 视频还没就绪时忽略 */
      }
    }
  },

  toggleSelect: (id) => {
    const frame = get().frames.find((f) => f.id === id);
    if (!frame) return;
    const selected = !frame.selected;
    set({
      frames: get().frames.map((f) => (f.id === id ? { ...f, selected, excluded: false } : f)),
      manual: { ...get().manual, [id]: selected },
      result: null,
    });
  },

  toggleExclude: (id) => {
    const frame = get().frames.find((f) => f.id === id);
    if (!frame) return;
    const excluded = !frame.excluded;
    const selected = excluded ? false : frame.selected;
    set({
      frames: get().frames.map((f) => (f.id === id ? { ...f, excluded, selected } : f)),
      manual: { ...get().manual, [id]: selected },
      result: null,
    });
  },

  adoptAll: () => {
    const manual = { ...get().manual };
    for (const f of get().frames) if (f.tier === 'pick') manual[f.id] = true;
    set({ frames: get().frames.map((f) => (f.tier === 'pick' ? { ...f, selected: true, excluded: false } : f)), manual });
  },

  clearSelection: () => {
    const manual: Record<number, boolean> = {};
    for (const f of get().frames) manual[f.id] = false;
    set({ frames: get().frames.map((f) => ({ ...f, selected: false })), manual });
  },

  patchExport: (p) => set({ exportOptions: { ...get().exportOptions, ...p }, result: markStale(get().result) }),

  setCrop: (id, crop) => {
    const next = { ...get().crops };
    if (crop) next[id] = crop;
    else delete next[id];
    set({ crops: next, result: markStale(get().result) });
  },

  setFrameText: (id, text) => {
    const next = { ...get().texts };
    if (text.trim()) next[id] = text;
    else delete next[id];
    set({ texts: next, result: markStale(get().result) });
  },

  setFrameLook: (id, patch) => {
    const next = { ...get().looks };
    const look = compactLook(get().exportOptions, { ...(next[id] ?? {}), ...patch });
    if (look) next[id] = look;
    else delete next[id];
    set({ looks: next, result: markStale(get().result) });
  },

  applyLookToFrames: (ids, look, overwrite) => {
    const g = get().exportOptions;
    const base = compactLook(g, look) ?? {};
    const next = { ...get().looks };
    let n = 0;
    for (const id of ids) {
      if (!overwrite && next[id]) continue;
      // 覆盖时以这次套用的设置为准；保留例外时才在原有例外上补字段
      // 例外里只保留和全局不同的字段，避免全局以后再改时被旧值卡住
      const merged = compactLook(g, overwrite ? base : { ...next[id], ...base });
      if (merged) next[id] = merged;
      else delete next[id];
      n++;
    }
    set({ looks: next, result: markStale(get().result) });
    return n;
  },

  clearFrameLooks: (ids) => {
    const next = { ...get().looks };
    let touched = false;
    for (const id of ids) {
      if (next[id]) {
        delete next[id];
        touched = true;
      }
    }
    if (touched) set({ looks: next, result: markStale(get().result) });
  },

  setAdjust: (id, adj) => {
    const next = { ...get().adjust };
    if (adj) next[id] = adj;
    else delete next[id];
    set({ adjust: next, result: markStale(get().result) });
  },
  patchCopy: (p) => set({ copy: { ...get().copy, ...p } }),

  fillCopy: () => {
    const selected = get().frames.filter((f) => f.selected && !f.excluded);
    set({
      copy: {
        ...get().copy,
        title: get().copy.title || '我的表情',
        intro: get().copy.intro || '从视频里挑出来的日常瞬间',
        copyright: get().copy.copyright || '自制',
        meanings: selected.map((_, i) => MEANINGS[i % MEANINGS.length]),
      },
    });
  },

  runExport: async () => {
    const v = videoEl;
    const { frames, exportOptions, platform, copy } = get();
    if (!v) return;
    set({ exporting: true, error: null, result: null });
    const startedAt = performance.now();
    exportAbort = { aborted: false };
    const signal = exportAbort;
    try {
      const opts: ExportOptions = { ...exportOptions, platform };
      const result = await buildPackage(
        v,
        frames,
        opts,
        PROFILES[platform],
        copy,
        (p) => {
          const elapsed = (performance.now() - startedAt) / 1000;
          const etaSec = p.done > 0 && p.total > p.done ? (elapsed / p.done) * (p.total - p.done) : 0;
          set({ progress: { ...p, etaSec } });
        },
        get().crops,
        () => signal.aborted,
        get().adjust,
        get().texts,
        get().looks,
      );
      if (signal.aborted) {
        set({ exporting: false, progress: null });
        return;
      }
      set({ result, exporting: false, progress: null });
    } catch (e) {
      set({
        exporting: false,
        progress: null,
        error: signal.aborted ? null : (e as Error).message,
      });
    } finally {
      exportAbort = null;
    }
  },

  cancelExport: () => {
    if (exportAbort) exportAbort.aborted = true;
  },
}));

// ---------- 工作现场自动保存 ----------
let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** 视频文件有变化才需要写进 IndexedDB，其他改动只更新选择与文案 */
let videoDirty = false;

useStore.subscribe((state) => {
  if (state.stage === 'import' || state.loading || state.exporting || state.progress) return;
  if (state.frames.length === 0) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const s = useStore.getState();
    if (s.stage === 'import' || s.frames.length === 0) return;
    const video = videoDirty ? sourceFile : undefined;
    void saveSession({
      savedAt: Date.now(),
      fileName: s.info?.fileName ?? '',
      fileSize: sourceFile?.size ?? 0,
      video,
      info: s.info ? { ...s.info, url: '' } : { duration: 0, width: 0, height: 0, fileName: '', url: '' },
      frames: s.frames,
      manual: s.manual,
      crops: s.crops,
      adjust: s.adjust,
      texts: s.texts,
      looks: s.looks,
      copy: s.copy,
      exportOptions: s.exportOptions,
      target: s.target,
      platform: s.platform,
      stage: s.stage === 'settings' ? 'settings' : 'work',
    }).then(() => {
      if (video && sourceFile === video) videoDirty = false;
    }).catch(() => {
      /* 存不下就算了，不影响当前使用 */
    });
  }, 1500);
});

// 开发环境暴露一份状态，方便自动化测试排查
const devEnv = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
if (devEnv?.DEV) {
  (window as unknown as { __fkStore?: typeof useStore }).__fkStore = useStore;
}
