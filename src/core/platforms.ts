export interface AssetSpec {
  key: string;
  label: string;
  width: number;
  height: number;
  maxKB: number;
  formats: string[];
  transparent: boolean;
  count: number | 'sticker';
  note: string;
  /** 允许的边长区间（正方形），存在时不要求严格等于 width/height */
  sizeRange?: [number, number];
}

export interface PlatformProfile {
  id: 'wechat' | 'douyin';
  name: string;
  tagline: string;
  counts: number[];
  /** 允许的张数区间；抖音只能取 counts 里的值，故不设区间 */
  countRange?: [number, number];
  sticker: { size: number; min: number; max: number; maxKB: number; formats: string[] };
  assets: AssetSpec[];
  copy: { title: number; intro: number; meaning: number; copyright: number };
}

export const WECHAT: PlatformProfile = {
  id: 'wechat',
  name: '微信',
  tagline: '审核约 5 个工作日 · 8～24 张',
  counts: [8, 16, 24],
  countRange: [8, 24],
  sticker: { size: 240, min: 240, max: 240, maxKB: 500, formats: ['GIF', 'PNG', 'JPG'] },
  assets: [
    { key: 'sticker', label: '表情图', width: 240, height: 240, maxKB: 500, formats: ['GIF', 'PNG'], transparent: false, count: 'sticker', note: '动态必须 GIF，整套全动或全静' },
    { key: 'banner', label: '详情页横幅', width: 750, height: 400, maxKB: 500, formats: ['PNG', 'JPG'], transparent: false, count: 1, note: '不带文字、不用白底、不透明' },
    { key: 'cover', label: '表情封面', width: 240, height: 240, maxKB: 500, formats: ['PNG'], transparent: true, count: 1, note: '必须透明底、无白描边、不要方框' },
    { key: 'icon', label: '聊天图标', width: 50, height: 50, maxKB: 100, formats: ['PNG'], transparent: true, count: 1, note: '必须透明底、建议只用头部' },
  ],
  copy: { title: 8, intro: 80, meaning: 4, copyright: 10 },
};

export const DOUYIN: PlatformProfile = {
  id: 'douyin',
  name: '抖音',
  tagline: '审核约 1 个工作日 · 8/16/24 张',
  counts: [8, 16, 24],
  sticker: { size: 480, min: 240, max: 1000, maxKB: 5120, formats: ['GIF', 'PNG', 'JPG', 'WEBP'] },
  assets: [
    { key: 'sticker', label: '系列主图', width: 480, height: 480, maxKB: 5120, formats: ['GIF', 'PNG'], transparent: false, count: 'sticker', note: '240～1000 像素，≤5MB', sizeRange: [240, 1000] },
    { key: 'cover', label: '系列封面', width: 480, height: 480, maxKB: 10240, formats: ['PNG'], transparent: true, count: 1, note: '必须透明底，≤10MB', sizeRange: [240, 1000] },
  ],
  copy: { title: 12, intro: 40, meaning: 4, copyright: 12 },
};

export const PROFILES = { wechat: WECHAT, douyin: DOUYIN } as const;
