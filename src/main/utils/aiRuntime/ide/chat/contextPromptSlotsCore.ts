/**
 * contextPromptSlotsCore — 提示来源片段槽位解析纯核心（无 IO）。
 *
 * 口径：
 * - 每个来源片段必须在目标段内唯一出现，且不与其他来源重叠，才归因到精确区间；
 * - 同一类别同一路径（无路径则同标签）只保留首个来源；
 * - 段内归因 token 合计不超过段预算；
 * - 装配期解析一次并随快照记录，报告直接消费槽位，避免二次扫描造成区间漂移。
 */

/** 指令文件/技能来源类别 */
export type ContextPromptSourceCategory = 'instruction-files' | 'skills';

/** 提示词段归属的报告类别 */
export type ContextPromptSegmentSection = 'system-prompt' | 'dynamic';

/** 系统提示段（用于定位来源与去重计费） */
export interface ContextPromptSegment {
  /** 段 id（来源用它声明归属） */
  id: string;
  /** 段展示名 */
  label: string;
  /** 有效提示词文本 */
  text: string;
  /** 段 token 估算 */
  tokens: number;
  /** 段归属的报告类别 */
  section: ContextPromptSegmentSection;
}

/** 待归因的指令文件/技能来源 */
export interface ContextPromptSource {
  /** 来源 id（同类内重复只计一次） */
  id: string;
  /** 来源类别 */
  category: ContextPromptSourceCategory;
  /** 展示名 */
  label: string;
  /** 文件路径（可选） */
  path?: string;
  /** 声明所在段 id */
  segmentId: string;
  /** 构建时写入 system 的精确片段 */
  fragment: string;
  /** 片段 token 估算 */
  tokens: number;
}

/** 已归因来源槽位（区间相对目标段文本，终点不含） */
export interface ContextPromptSourceSlot {
  /** 来源定义 */
  source: ContextPromptSource;
  /** 所在段下标 */
  segmentIndex: number;
  /** 目标段 id */
  segmentId: string;
  /** 片段起点（含） */
  start: number;
  /** 片段终点（不含） */
  end: number;
  /** 参与计费的 token（已按段预算收缩） */
  tokens: number;
}

/** 槽位解析结果 */
export interface ContextPromptSlotResolution {
  /** 已归因槽位（按段下标与起点升序） */
  slots: readonly ContextPromptSourceSlot[];
  /** 未能归因的来源数 */
  unattributedCount: number;
}

/** 统计片段在文本中的出现次数 */
export function countPromptFragment(text: string, fragment: string): number {
  if (!fragment) {
    return 0;
  }
  let count = 0;
  let cursor = text.indexOf(fragment);
  while (cursor >= 0) {
    count += 1;
    cursor = text.indexOf(fragment, cursor + fragment.length);
  }
  return count;
}

/** 来源去重键：同一文件/同类只保留首次出现 */
function promptSourceIdentity(source: ContextPromptSource): string {
  return `${source.category}\u0001${source.path ?? source.label}`;
}

/**
 * 按预算收缩 token 列表（仅在合计超预算时按最大余数法等比下调）
 *
 * @param tokens 原始 token 列表
 * @param budget 段预算
 * @returns 收缩后的 token 列表（合计不超过预算）
 */
export function fitPromptTokens(tokens: readonly number[], budget: number): number[] {
  const safeBudget = Math.max(0, Math.floor(budget));
  const safeTokens = tokens.map((token) => Math.max(0, Math.floor(token)));
  const sum = safeTokens.reduce((total, token) => total + token, 0);
  if (sum <= safeBudget) {
    return safeTokens;
  }
  if (safeBudget === 0) {
    return safeTokens.map(() => 0);
  }
  const scaled = safeTokens.map((token, index) => {
    const exact = (token * safeBudget) / sum;
    return { index, tokens: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  const remainder = safeBudget - scaled.reduce((total, item) => total + item.tokens, 0);
  const ranked = [...scaled].sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (let index = 0; index < remainder; index += 1) {
    ranked[index % ranked.length].tokens += 1;
  }
  return scaled.map((item) => item.tokens);
}

/** 未归因候选（定位成功但尚未通过重叠校验） */
interface PromptSourceCandidate {
  /** 来源定义 */
  source: ContextPromptSource;
  /** 所在段下标 */
  segmentIndex: number;
  /** 片段起点 */
  start: number;
  /** 片段终点（不含） */
  end: number;
  /** 原始 token */
  tokens: number;
}

/**
 * 解析来源片段到段内槽位。
 *
 * @param segments 实际生效的提示词段
 * @param sources 待归因来源
 * @returns 已归因槽位与未归因来源数
 */
export function resolvePromptSourceSlots(
  segments: readonly ContextPromptSegment[],
  sources: readonly ContextPromptSource[],
): ContextPromptSlotResolution {
  const segmentIndexById = new Map<string, number>();
  segments.forEach((segment, index) => {
    segmentIndexById.set(segment.id, index);
  });

  const seenIdentities = new Set<string>();
  const candidates: PromptSourceCandidate[] = [];
  let unattributedCount = 0;
  for (const source of sources) {
    const identity = promptSourceIdentity(source);
    if (seenIdentities.has(identity)) {
      continue;
    }
    seenIdentities.add(identity);
    if (!source.fragment) {
      unattributedCount += 1;
      continue;
    }
    const segmentIndex = segmentIndexById.get(source.segmentId);
    if (segmentIndex === undefined) {
      unattributedCount += 1;
      continue;
    }
    const segment = segments[segmentIndex];
    const localCount = countPromptFragment(segment.text, source.fragment);
    const totalCount = segments.reduce(
      (count, item) => count + countPromptFragment(item.text, source.fragment),
      0,
    );
    // info 片段必须只出现在目标段一次：重复或跨段出现都无法确定唯一区间
    if (localCount !== 1 || totalCount !== 1) {
      unattributedCount += 1;
      continue;
    }
    const start = segment.text.indexOf(source.fragment);
    candidates.push({
      source,
      segmentIndex,
      start,
      end: start + source.fragment.length,
      tokens: Math.max(0, Math.floor(source.tokens)),
    });
  }

  // 同段内重叠候选互相排斥：任何重叠都不得归因，避免同一内容重复计费
  const claimedBySegment = new Map<number, PromptSourceCandidate[]>();
  for (const candidate of candidates) {
    const overlaps = candidates.some(
      (other) =>
        other !== candidate &&
        other.segmentIndex === candidate.segmentIndex &&
        candidate.start < other.end &&
        candidate.end > other.start,
    );
    if (overlaps) {
      unattributedCount += 1;
      continue;
    }
    const list = claimedBySegment.get(candidate.segmentIndex) ?? [];
    list.push(candidate);
    claimedBySegment.set(candidate.segmentIndex, list);
  }

  const slots: ContextPromptSourceSlot[] = [];
  for (const [segmentIndex, claims] of claimedBySegment) {
    const segment = segments[segmentIndex];
    const fitted = fitPromptTokens(
      claims.map((claim) => claim.tokens),
      segment.tokens,
    );
    claims.forEach((claim, index) => {
      slots.push({
        source: claim.source,
        segmentIndex,
        segmentId: segment.id,
        start: claim.start,
        end: claim.end,
        tokens: fitted[index],
      });
    });
  }
  slots.sort((left, right) => left.segmentIndex - right.segmentIndex || left.start - right.start);
  return { slots, unattributedCount };
}
