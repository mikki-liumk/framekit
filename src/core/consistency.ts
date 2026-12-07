import { hamming } from './dedupe';
import { PROFILES } from './platforms';
import type { CopyInfo } from './export';
import type { ExportOptions, Frame } from './types';

export type Risk = 'high' | 'mid' | 'low';

export interface DupPair {
  /** 按导出顺序的 1 基序号 */
  a: number;
  b: number;
  aTime: number;
  bTime: number;
  distance: number;
  /** 两张文案不同（换字凑数的情况） */
  textDiff: boolean;
}

export interface ConsistencyIssue {
  risk: Risk;
  title: string;
  detail: string;
  /** 涉及的导出序号，点一下能跳到表情墙 */
  frames?: number[];
}

export interface ConsistencyStats {
  count: number;
  pairs: number;
  nearDup: number;
  exactDup: number;
  textCoverage: number;
  uniqueTexts: number;
  meaningsFilled: number;
  meaningDuplicates: number;
  gif: boolean;
  style: string;
  cutout: boolean;
  coverCutout: boolean;
}

export interface ConsistencyReport {
  /** 0～100，越高越危险 */
  score: number;
  level: Risk;
  label: string;
  summary: string;
  issues: ConsistencyIssue[];
  pairs: DupPair[];
  stats: ConsistencyStats;
}

const RISK_LABEL: Record<Risk, string> = { high: '高风险', mid: '中风险', low: '低风险' };

function effectiveTexts(frames: Frame[], opts: ExportOptions, texts: Record<number, string>): string[] {
  return frames.map((f) => (opts.text.enabled ? (texts[f.id] ?? opts.text.content).trim() : ''));
}

/**
 * 整套一致性检查：只看选中的帧，不需要渲染。
 * 重点是把平台「整套只是文字或细节不同会被判重复」这条规则量化成具体帧号。
 */
export function checkConsistency(
  allFrames: Frame[],
  opts: ExportOptions,
  texts: Record<number, string>,
  copy: CopyInfo,
  platform: 'wechat' | 'douyin',
): ConsistencyReport {
  const frames = allFrames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time);
  const profile = PROFILES[platform];
  const issues: ConsistencyIssue[] = [];
  const pairs: DupPair[] = [];

  const content = effectiveTexts(frames, opts, texts);
  const n = frames.length;

  let exactDup = 0;
  let nearDup = 0;
  let textOnly = 0;

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = hamming(frames[i].hash, frames[j].hash);
      const textDiff = content[i] !== content[j];
      if (d <= 2) exactDup++;
      if (d < 8) {
        nearDup++;
        if (textDiff && opts.text.enabled) textOnly++;
        pairs.push({
          a: i + 1,
          b: j + 1,
          aTime: frames[i].time,
          bTime: frames[j].time,
          distance: d,
          textDiff,
        });
      }
    }
  }
  pairs.sort((x, y) => x.distance - y.distance || x.a - y.a);

  // 同一句文案用在多张上
  const textGroups = new Map<string, number[]>();
  content.forEach((t, i) => {
    if (!t) return;
    const list = textGroups.get(t) ?? [];
    list.push(i + 1);
    textGroups.set(t, list);
  });
  const repeatedTextGroups = [...textGroups.entries()].filter(([, idx]) => idx.length >= 3);

  const meanings = copy.meanings.filter(Boolean);
  const meaningCount = new Map<string, number>();
  for (const m of meanings) meaningCount.set(m, (meaningCount.get(m) ?? 0) + 1);
  const meaningDuplicates = [...meaningCount.values()].filter((c) => c > 1).length;

  const textCoverage = n === 0 ? 0 : content.filter(Boolean).length / n;

  // ---------- 问题清单 ----------
  const exactPairs = pairs.filter((p) => p.distance <= 2);
  if (exactPairs.length > 0) {
    issues.push({
      risk: 'high',
      title: `${exactPairs.length} 组画面几乎完全相同`,
      detail:
        exactPairs
          .slice(0, 3)
          .map((p) => `#${String(p.a).padStart(2, '0')} 与 #${String(p.b).padStart(2, '0')}（距离 ${p.distance}）`)
          .join('、') + (exactPairs.length > 3 ? ` 等 ${exactPairs.length} 组` : '') + '，微信容易判重复，建议换帧或改取景。',
      frames: exactPairs.flatMap((p) => [p.a, p.b]),
    });
  }

  const softPairs = pairs.filter((p) => p.distance > 2);
  if (softPairs.length > 0) {
    issues.push({
      risk: 'mid',
      title: `${softPairs.length} 组构图接近`,
      detail:
        softPairs
          .slice(0, 3)
          .map((p) => `#${String(p.a).padStart(2, '0')}↔#${String(p.b).padStart(2, '0')}（${p.distance}）`)
          .join('、') + (softPairs.length > 3 ? ' 等' : '') + '，换帧或换个裁切位置会更稳。',
      frames: softPairs.flatMap((p) => [p.a, p.b]),
    });
  }

  const textOnlyPairs = pairs.filter((p) => p.textDiff && p.distance < 8 && opts.text.enabled);
  if (textOnlyPairs.length > 0) {
    issues.push({
      risk: 'mid',
      title: `${textOnlyPairs.length} 组只是换了文案`,
      detail: '同一画面配不同文字，属于平台提示的「只是文字或细节不同」，建议至少换几张不同画面。',
      frames: textOnlyPairs.flatMap((p) => [p.a, p.b]),
    });
  }

  if (repeatedTextGroups.length > 0) {
    issues.push({
      risk: 'mid',
      title: `${repeatedTextGroups.length} 句文案在多张上重复`,
      detail: repeatedTextGroups
        .slice(0, 2)
        .map(([t, idx]) => `「${t}」用于 ${idx.length} 张`)
        .join('；') + '，整套看起来会更像同一张的变体。',
      frames: repeatedTextGroups.flatMap(([, idx]) => idx),
    });
  }

  const [lo, hi] = profile.countRange ?? [profile.counts[0], profile.counts[profile.counts.length - 1]];
  if (n < lo || n > hi) {
    issues.push({
      risk: 'high',
      title: `数量 ${n} 张不在平台范围`,
      detail: `${profile.name}要求 ${lo}～${hi} 张，先把数量选对。`,
    });
  }

  if (meanings.length < n) {
    issues.push({
      risk: 'high',
      title: `含义词只有 ${meanings.length} 个`,
      detail: `每张都要有含义词，还差 ${n - meanings.length} 个。`,
    });
  }

  if (meaningDuplicates > 0) {
    issues.push({
      risk: 'mid',
      title: `${meaningDuplicates} 个含义词重复`,
      detail: '含义词重复会让投稿页面出现同名表情，建议换成不同的情绪词。',
    });
  }

  if (!opts.coverCutout) {
    issues.push({
      risk: 'mid',
      title: '封面抠图已关闭',
      detail: '微信封面必须透明底，开启「封面与图标自动抠透明底」更稳。',
    });
  }

  if (!copy.title.trim()) {
    issues.push({ risk: 'mid', title: '还没填表情名称', detail: '投稿必填，先填一个不超过 8 个字的名称。' });
  }
  if (!copy.copyright.trim()) {
    issues.push({ risk: 'mid', title: '还没填版权信息', detail: '投稿必填，填设计师或工作室名称。' });
  }

  if (opts.text.enabled && textCoverage < 1) {
    issues.push({
      risk: 'low',
      title: `${n - Math.round(textCoverage * n)} 张没有文字`,
      detail: '全局文字已开，但部分帧没套上，检查一下是否被单帧设置覆盖。',
    });
  }

  // ---------- 打分 ----------
  let score = 0;
  score += Math.min(45, exactDup * 15);
  score += Math.min(24, Math.max(0, nearDup - exactDup) * 6);
  score += Math.min(16, textOnlyPairs.length * 8);
  score += Math.min(12, repeatedTextGroups.length * 6);
  score += Math.min(12, meaningDuplicates * 6);
  if (n < lo || n > hi) score += 20;
  if (meanings.length < n) score += 20;
  if (!opts.coverCutout) score += 12;
  if (!copy.title.trim()) score += 4;
  if (!copy.copyright.trim()) score += 4;
  score = Math.min(100, Math.round(score));

  const level: Risk = score >= 50 ? 'high' : score >= 20 ? 'mid' : 'low';
  const summary =
    n === 0
      ? '还没选中任何帧。'
      : level === 'low'
        ? `${n} 张画面差异够大，整套看起来不会像同一张的变体。`
        : level === 'mid'
          ? `${n} 张里有 ${nearDup} 组画面接近，建议换掉几张再提交。`
          : `${n} 张里有 ${exactDup} 组几乎相同，按当前状态提交大概率被判重复。`;

  issues.sort((x, y) => {
    const w: Record<Risk, number> = { high: 0, mid: 1, low: 2 };
    return w[x.risk] - w[y.risk];
  });

  return {
    score,
    level,
    label: RISK_LABEL[level],
    summary,
    issues,
    pairs,
    stats: {
      count: n,
      pairs: (n * (n - 1)) / 2,
      nearDup,
      exactDup,
      textCoverage,
      uniqueTexts: textGroups.size,
      meaningsFilled: meanings.length,
      meaningDuplicates,
      gif: opts.animated,
      style: opts.style,
      cutout: opts.cutout,
      coverCutout: opts.coverCutout,
    },
  };
}
