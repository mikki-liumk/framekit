import type { TextSpec } from './types';

export type FontId = 'sans' | 'round' | 'serif' | 'kai' | 'hand';

export interface FontDef {
  id: FontId;
  label: string;
  /** CSS 字体栈：优先系统自带，找不到会自然回退 */
  stack: string;
  weight: number;
  /** 首选字体族，用于等待字体加载完成后再画到画布上 */
  primary: string;
}

/** 只用系统字体，不额外下载；Mac / Windows 都能命中各自的手写体 */
export const FONTS: FontDef[] = [
  {
    id: 'sans',
    label: '黑体',
    stack: '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",sans-serif',
    weight: 700,
    primary: '"PingFang SC"',
  },
  {
    id: 'round',
    label: '圆体',
    stack: '"Yuanti SC","YouYuan","Hiragino Maru Gothic ProN","PingFang SC",sans-serif',
    weight: 700,
    primary: '"Yuanti SC"',
  },
  {
    id: 'serif',
    label: '宋体',
    stack: '"Songti SC","SimSun","Noto Serif CJK SC",serif',
    weight: 700,
    primary: '"Songti SC"',
  },
  {
    id: 'kai',
    label: '楷体',
    stack: '"Kaiti SC","KaiTi","STKaiti","BiauKai",serif',
    weight: 600,
    primary: '"Kaiti SC"',
  },
  {
    id: 'hand',
    label: '手写',
    // 自带开源毛笔体（OFL），Windows/Mac 都能得到一致效果；找不到时退回系统手写体
    stack: '"Ma Shan Zheng","Hannotate SC","HanziPen SC","Kaiti SC","KaiTi",cursive',
    weight: 400,
    primary: '"Ma Shan Zheng"',
  },
];

export type PresetId = 'classic' | 'yellow' | 'capsule' | 'shadow' | 'red' | 'marker' | 'gradient' | 'sticker' | 'vertical' | 'custom';

export interface TextPreset {
  id: PresetId;
  label: string;
  /** 只覆盖这些字段，字体与字号不动 */
  patch: Pick<
    TextSpec,
    'color' | 'stroke' | 'strokeColor' | 'bg' | 'bgColor' | 'shadow' | 'gradient' | 'color2' | 'vertical' | 'sticker' | 'stickerColor'
  >;
}

export const TEXT_PRESETS: TextPreset[] = [
  {
    id: 'classic',
    label: '白字黑边',
    patch: {
      color: '#ffffff',
      stroke: 3,
      strokeColor: '#14120e',
      bg: 'none',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 0,
      gradient: false,
      color2: '#ffe24a',
      vertical: false,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
  {
    id: 'yellow',
    label: '荧光黄',
    patch: {
      color: '#ffe24a',
      stroke: 3,
      strokeColor: '#3a2400',
      bg: 'none',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 0,
      gradient: false,
      color2: '#ff7a45',
      vertical: false,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
  {
    id: 'capsule',
    label: '黑底胶囊',
    patch: {
      color: '#ffffff',
      stroke: 0,
      strokeColor: '#14120e',
      bg: 'capsule',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 0,
      gradient: false,
      color2: '#ffe24a',
      vertical: false,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
  {
    id: 'shadow',
    label: '白字投影',
    patch: {
      color: '#ffffff',
      stroke: 2,
      strokeColor: '#14120e',
      bg: 'none',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 6,
      gradient: false,
      color2: '#ffe24a',
      vertical: false,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
  {
    id: 'red',
    label: '红字白边',
    patch: {
      color: '#e8382f',
      stroke: 3,
      strokeColor: '#ffffff',
      bg: 'none',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 0,
      gradient: false,
      color2: '#ffd166',
      vertical: false,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
  {
    id: 'marker',
    label: '荧光笔',
    patch: {
      color: '#14120e',
      stroke: 0,
      strokeColor: '#14120e',
      bg: 'marker',
      bgColor: 'rgba(255,226,74,0.85)',
      shadow: 0,
      gradient: false,
      color2: '#ffe24a',
      vertical: false,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
  {
    id: 'gradient',
    label: '渐变立体',
    patch: {
      color: '#ffe9a8',
      stroke: 4,
      strokeColor: '#7a2e00',
      bg: 'none',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 5,
      gradient: true,
      color2: '#ff7a1a',
      vertical: false,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
  {
    id: 'sticker',
    label: '波浪贴纸',
    patch: {
      color: '#2a1c10',
      stroke: 0,
      strokeColor: '#2a1c10',
      bg: 'none',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 6,
      gradient: false,
      color2: '#ffb347',
      vertical: false,
      sticker: true,
      stickerColor: '#fff7e6',
    },
  },
  {
    id: 'vertical',
    label: '竖排大字',
    patch: {
      color: '#ffffff',
      stroke: 4,
      strokeColor: '#14120e',
      bg: 'none',
      bgColor: 'rgba(18,16,12,0.72)',
      shadow: 0,
      gradient: false,
      color2: '#ffe24a',
      vertical: true,
      sticker: false,
      stickerColor: '#ffffff',
    },
  },
];

/** 自定义预设：存在浏览器本地，只保存样式，不保存文字内容 */
export interface CustomPreset {
  id: string;
  label: string;
  spec: Omit<TextSpec, 'content' | 'enabled'>;
}

const CUSTOM_KEY = 'framekit-text-presets-v1';

export function loadCustomPresets(): CustomPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as CustomPreset[];
    return Array.isArray(list) ? list.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function saveCustomPresets(list: CustomPreset[]): void {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(list.slice(0, 20)));
  } catch {
    // 本地存储满了就算了
  }
}


/** 画布不会等 webfont，导出前先确保字体已就绪 */
export async function ensureTextFont(id: string): Promise<void> {
  const f = fontById(id);
  try {
    await document.fonts.load(`${f.weight} 40px ${f.primary}`);
  } catch {
    // 字体加载失败就用回退字体，不影响导出
  }
}

export function fontById(id: string): FontDef {
  return FONTS.find((f) => f.id === id) ?? FONTS[0];
}
