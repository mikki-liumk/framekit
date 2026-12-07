import { hamming } from './dedupe';
import type { Frame, Metrics } from './types';

function reasonsFor(m: Metrics): string[] {
  const r: string[] = [];
  if (m.sharpness > 0.62) r.push('清晰');
  else if (m.sharpness < 0.3) r.push('偏糊');
  if (m.exposure > 0.72) r.push('曝光好');
  else if (m.exposure < 0.4) r.push('偏暗或过曝');
  if (m.subject > 0.6) r.push('主体居中');
  if (m.color > 0.55) r.push('色彩饱满');
  return r;
}

export interface RecommendResult {
  frames: Frame[];
  pickIds: Set<number>;
}

/**
 * 推荐：先按质量排序贪心挑选，要求彼此差异足够大、时间上不扎堆，
 * 再补足数量。返回带理由与分档的新数组。
 */
export function recommend(frames: Frame[], target: number, duration: number): RecommendResult {
  const enriched = frames.map((f) => ({ ...f, reasons: reasonsFor(f.metrics) }));
  const byQuality = [...enriched].sort((a, b) => b.score - a.score);

  const picked: Frame[] = [];
  const minGap = duration / Math.max(1, target) / 2.6;

  // 先按「画面相似度」粗聚类，估计这段视频到底有几个不同画面；
  // 画面不够多时少推荐，而不是拿几乎相同的帧凑数。
  const clusters: Frame[] = [];
  for (const f of byQuality) {
    if (!clusters.some((c) => hamming(c.hash, f.hash) < 6)) clusters.push(f);
  }
  const cap = Math.min(target, clusters.length);

  // 第一轮：质量优先，差异 + 间隔约束
  for (const f of byQuality) {
    if (picked.length >= cap) break;
    if (f.score < 18) continue;
    const tooSimilar = picked.some((p) => hamming(p.hash, f.hash) < 8);
    if (tooSimilar) continue;
    const tooClose = picked.some((p) => Math.abs(p.time - f.time) < minGap);
    if (tooClose) continue;
    picked.push(f);
  }

  // 第二轮：放宽时间约束，只保差异，补齐数量
  if (picked.length < cap) {
    for (const f of byQuality) {
      if (picked.length >= cap) break;
      if (picked.some((p) => p.id === f.id)) continue;
      if (f.score < 12) continue;
      if (picked.some((p) => hamming(p.hash, f.hash) < 6)) continue;
      picked.push(f);
    }
  }

  // 第三轮：差异不够时按「与已选帧最不相似」的顺序补，几乎相同的帧不硬塞
  if (picked.length < cap) {
    const rest = enriched
      .filter((f) => !picked.some((p) => p.id === f.id) && f.score >= 12)
      .map((f) => ({ f, d: Math.min(...picked.map((p) => hamming(p.hash, f.hash))) }))
      .filter((x) => x.d >= 1)
      .sort((a, b) => b.d - a.d || b.f.score - a.f.score);
    for (const { f } of rest) {
      if (picked.length >= cap) break;
      picked.push(f);
    }
  }

  const pickIds = new Set(picked.map((f) => f.id));

  // 标记重复/低质为已过滤，其余为备选
  const result = enriched.map((f) => {
    const dupOf = picked.find((p) => p.id !== f.id && hamming(p.hash, f.hash) < 6);
    if (pickIds.has(f.id)) {
      const idx = picked.findIndex((p) => p.id === f.id) + 1;
      const reasons = [...f.reasons];
      if (dupOf) reasons.push('与推荐重复');
      return { ...f, tier: 'pick' as const, selected: true, reasons: [`#${idx}`, ...reasons] };
    }
    if (dupOf) {
      return { ...f, tier: 'filtered' as const, reasons: ['与 #' + (picked.findIndex((p) => p.id === dupOf.id) + 1) + ' 几乎相同'] };
    }
    if (f.score < 22) {
      return { ...f, tier: 'filtered' as const, reasons: ['模糊或曝光差'] };
    }
    return { ...f, tier: 'alt' as const };
  });

  return { frames: result, pickIds };
}
