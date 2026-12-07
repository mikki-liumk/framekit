import type { Style } from './image';
import type { FontId, PresetId } from './text';
export type Strategy = 'interval' | 'scene' | 'range' | 'dense';

export type Tier = 'pick' | 'alt' | 'filtered';

export interface Metrics {
  /** 清晰度 0-1 */
  sharpness: number;
  /** 曝光 0-1 */
  exposure: number;
  /** 主体显著度 0-1 */
  subject: number;
  /** 色彩丰富度 0-1 */
  color: number;
}

export interface Frame {
  id: number;
  /** 秒 */
  time: number;
  /** 小缩略图 dataURL */
  thumb: string;
  score: number;
  metrics: Metrics;
  /** 64 位差值哈希 */
  hash: string;
  reasons: string[];
  selected: boolean;
  excluded: boolean;
  tier: Tier;
}

export interface VideoInfo {
  duration: number;
  width: number;
  height: number;
  fileName: string;
  url: string;
}

/** 手动取景框：中心点按画面宽高归一化，边长按短边归一化 */
export interface Crop {
  cx: number;
  cy: number;
  side: number;
}

/** 单帧微调：亮度与对比度用百分比，翻转按水平方向 */
export interface Adjust {
  brightness: number;
  contrast: number;
  flip: boolean;
}

export interface ExtractOptions {
  strategy: Strategy;
  /** 等间隔：总张数 */
  count: number;
  /** 等间隔：每 N 秒 */
  every: number;
  /** 区间抽帧 */
  start: number;
  end: number;
  fps: number;
  /** 场景切换阈值 0-1 */
  sceneThreshold: number;
}

/** 图上文字：尺寸按 240 宽的出图换算，导出时按实际边长缩放 */
export interface TextSpec {
  enabled: boolean;
  /** 支持换行，最多两行建议 */
  content: string;
  /** 字号（240 宽下的像素） */
  size: number;
  color: string;
  /** 描边宽度（240 宽下的像素），0 为不描边 */
  stroke: number;
  strokeColor: string;
  position: TextPos;
  /** 文字样式预设 */
  preset: PresetId;
  /** 字体：黑体/圆体/宋体/楷体/手写 */
  font: FontId;
  /** 背景：无、黑底胶囊、荧光笔色块 */
  bg: 'none' | 'capsule' | 'marker';
  bgColor: string;
  /** 投影模糊半径（240 宽下的像素），0 为不加 */
  shadow: number;
  /** 手写感：每个字轻微歪斜，像手写 */
  wobble: boolean;
  /** 竖排：一行字变成一列，多行从右往左排 */
  vertical: boolean;
  /** 渐变填充：从 color 渐变到 color2 */
  gradient: boolean;
  color2: string;
  /** 波浪边贴纸底 */
  sticker: boolean;
  stickerColor: string;
  /** 贴纸倾斜角度（度），默认 -2.6 */
  stickerTilt?: number;
  /** 波浪密度倍数，1 为自动，默认 1 */
  stickerWaves?: number;
}

export type TextPos =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right';

export interface ExportOptions {
  platform: 'wechat' | 'douyin';
  /** 出图风格：原图（默认）、AI 动漫风格，以及若干快速滤镜预设 */
  style: Style;
  /** 风格强度 0-100，漫画分色层数与描边粗细都跟着变 */
  styleStrength: number;
  /** 输出边长（微信固定 240） */
  stickerSize: number;
  /** 每张是否做成 GIF */
  animated: boolean;
  /** GIF 单张时长（秒） */
  gifDuration: number;
  /** 抠图透明底 */
  cutout: boolean;
  /** 封面与图标单独抠图，保证透明底 */
  coverCutout: boolean;
  /** 描边像素 */
  outline: number;
  /** 封面来源帧 id */
  coverFrameId: number | null;
  /** 横幅来源帧 id */
  bannerFrameId: number | null;
  /** 是否一并导出原图 */
  exportOriginals: boolean;
  /** 图上文字 */
  text: TextSpec;
}

/** 单帧加工覆盖：只记录和全局不同的部分，批量加工时作为「单帧例外」保留 */
export interface FrameLook {
  style?: Style;
  styleStrength?: number;
  cutout?: boolean;
  outline?: number;
}
