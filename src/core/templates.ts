import type { Style } from './image';
import type { TextSpec } from './types';

export interface Template {
  id: string;
  label: string;
  note: string;
  /** 套用时覆盖的全局设置；文字只覆盖列出的字段，内容不动 */
  patch: {
    style?: Style;
    styleStrength?: number;
    outline?: number;
    text: Partial<TextSpec>;
  };
}

/** 模板只改「样式组合」，不锁内容：文字内容、选帧、取景都不动 */
export const TEMPLATES: Template[] = [
  {
    id: 'plain',
    label: '无字纯图',
    note: '原图直出，不加字不加边，适合表情本身够清楚',
    patch: { style: 'original', outline: 0, text: { enabled: false } },
  },
  {
    id: 'caption',
    label: '上图下字',
    note: '白字黑边放在底部，最稳的聊天表情版式',
    patch: {
      style: 'original',
      outline: 0,
      text: {
        enabled: true,
        position: 'bottom',
        size: 28,
        color: '#ffffff',
        stroke: 3,
        strokeColor: '#14120e',
        bg: 'none',
        shadow: 0,
        preset: 'classic',
        font: 'sans',
        vertical: false,
        gradient: false,
        sticker: false,
      },
    },
  },
  {
    id: 'sticker',
    label: '贴纸居中',
    note: '黄色波浪贴纸 + 黑字，画面居中更抢眼',
    patch: {
      style: 'original',
      outline: 0,
      text: {
        enabled: true,
        position: 'center',
        size: 26,
        color: '#14120e',
        stroke: 0,
        bg: 'none',
        shadow: 0,
        preset: 'yellow',
        font: 'round',
        vertical: false,
        gradient: false,
        sticker: true,
        stickerColor: '#ffe24a',
      },
    },
  },
  {
    id: 'badge',
    label: '圆角白边',
    note: '主图加白描边，底部黑底胶囊字幕，小尺寸也读得清',
    patch: {
      style: 'original',
      outline: 3,
      text: {
        enabled: true,
        position: 'bottom',
        size: 24,
        color: '#ffffff',
        stroke: 0,
        bg: 'capsule',
        bgColor: 'rgba(18,16,12,0.72)',
        shadow: 0,
        preset: 'capsule',
        font: 'round',
        vertical: false,
        gradient: false,
        sticker: false,
      },
    },
  },
  {
    id: 'subtitle',
    label: '双行字幕',
    note: '底部两行小字带投影，适合一句吐槽拆成两行',
    patch: {
      style: 'original',
      outline: 0,
      text: {
        enabled: true,
        position: 'bottom',
        size: 22,
        color: '#ffffff',
        stroke: 0,
        bg: 'none',
        shadow: 3,
        preset: 'classic',
        font: 'sans',
        vertical: false,
        gradient: false,
        sticker: false,
      },
    },
  },
];
