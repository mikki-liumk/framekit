import { create } from 'zustand';
import { openVideo } from './core/video';
import { extractFrames } from './core/extract';
import { recommend } from './core/select';
import { buildPackage, type CopyInfo, type ExportResult } from './core/export';
import { PROFILES } from './core/platforms';
import type { Crop, ExtractOptions, ExportOptions, Frame, Strategy, VideoInfo } from './core/types';

let videoEl: HTMLVideoElement | null = null;
let abort: AbortController | null = null;

export function getVideo(): HTMLVideoElement | null {
  return videoEl;
}

export type Filter = 'all' | 'pick' | 'unselected' | 'kept';

interface State {
  stage: 'import' | 'settings' | 'work';
  info: VideoInfo | null;
  loading: boolean;
  error: string | null;

  base: Frame[];
  frames: Frame[];
  target: number;
  platform: 'wechat' | 'douyin';
  filter: Filter;
  activeId: number | null;
  sorting: 'time' | 'score';

  extract: ExtractOptions;
  progress: { done: number; total: number; label: string } | null;
  crops: Record<number, Crop>;

  exportOptions: Omit<ExportOptions, 'platform'>;
  copy: CopyInfo;
  exporting: boolean;
  result: ExportResult | null;

  importFile: (file: File) => Promise<void>;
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
  patchExport: (p: Partial<State['exportOptions']>) => void;
  setCrop: (id: number, crop: Crop | null) => void;
  patchCopy: (p: Partial<CopyInfo>) => void;
  fillCopy: () => void;
  runExport: () => Promise<void>;
  cancelExtract: () => void;
}

const MEANINGS = [
  '开心', '无语', '震惊', '疑惑', '笑哭', '加油', '晚安', '点赞',
  '叹气', '得意', '委屈', '期待', '告辞', '收到', '拒绝', '害羞',
  '暴怒', '撒娇', '打call', '躺平', '困惑', '破防', '稳住', '离谱',
];

export const useStore = create<State>((set, get) => ({
  stage: 'import',
  info: null,
  loading: false,
  error: null,

  base: [],
  frames: [],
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

  exportOptions: {
    stickerSize: 240,
    animated: false,
    gifDuration: 0.8,
    cutout: true,
    outline: 0,
    coverFrameId: null,
    bannerFrameId: null,
    exportOriginals: false,
  },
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
    abort?.abort();
    if (videoEl) URL.revokeObjectURL(videoEl.src);
    videoEl = null;
    set({
      stage: 'import',
      info: null,
      base: [],
      frames: [],
      result: null,
      error: null,
      progress: null,
      crops: {},
      activeId: null,
      copy: { title: '', intro: '', copyright: '', meanings: [] },
    });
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
        frames: ranked,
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
    set({ target: n, frames, result: null });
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

  toggleSelect: (id) =>
    set({
      frames: get().frames.map((f) =>
        f.id === id ? { ...f, selected: !f.selected, excluded: false } : f,
      ),
      result: null,
    }),

  toggleExclude: (id) =>
    set({
      frames: get().frames.map((f) =>
        f.id === id ? { ...f, excluded: !f.excluded, selected: f.excluded ? f.selected : false } : f,
      ),
      result: null,
    }),

  adoptAll: () => set({ frames: get().frames.map((f) => (f.tier === 'pick' ? { ...f, selected: true } : f)) }),
  clearSelection: () => set({ frames: get().frames.map((f) => ({ ...f, selected: false })) }),

  patchExport: (p) => set({ exportOptions: { ...get().exportOptions, ...p }, result: null }),

  setCrop: (id, crop) => {
    const next = { ...get().crops };
    if (crop) next[id] = crop;
    else delete next[id];
    set({ crops: next, result: null });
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
    try {
      const opts: ExportOptions = { ...exportOptions, platform };
      const result = await buildPackage(
        v,
        frames,
        opts,
        PROFILES[platform],
        copy,
        (p) => set({ progress: p }),
        get().crops,
      );
      set({ result, exporting: false, progress: null });
    } catch (e) {
      set({ exporting: false, progress: null, error: (e as Error).message });
    }
  },
}));
