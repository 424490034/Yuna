/**
 * fuzzyEditCore — 精确/容差匹配落空后的阈值阶梯模糊编辑接线
 * 编排 editIntegration.resolveFuzzyLadderMatch：
 * 单次模糊命中判定、replace_all 区间迭代全替；
 * 结构化错误话术委托 fuzzyEditMessages 构建。
 */

import { resolveFuzzyLadderMatch } from './editIntegration';
import type { FuzzyClosestInfo } from './editIntegration';
import { buildFuzzyAmbiguousMessage, buildFuzzyNotFoundMessage } from './fuzzyEditMessages';

// info 多处精确命中话术经本模块再导出（调用方单点引入编辑类错误构建）
export { formatOccurrenceErrorMessage } from './fuzzyEditMessages';

/** 模糊命中后用于替换的字符区间（fileText 原文口径） */
export interface FuzzyReplaceRegion {
  /** 区间起始字符偏移（含） */
  start: number;
  /** 区间结束字符偏移（不含） */
  end: number;
  /** 替换文本（已按文件行尾风格归一） */
  text: string;
}

/** 模糊编辑解析结果 */
export type FuzzyEditResolution =
  /** 单次命中（replace_all=false）：走既有唯一性/替换管线 */
  | { kind: 'replace'; matchedOld: string; matchedNew: string; strategy: string }
  /** 迭代全替命中（replace_all=true）：按区间倒序一次应用 */
  | { kind: 'replace_all'; regions: FuzzyReplaceRegion[]; strategy: string }
  /** 多个过阈候选互不压倒：拒绝并指引补充上下文 */
  | { kind: 'ambiguous'; message: string }
  /** 无可用命中：附 closest 结构化预览的未命中错误 */
  | { kind: 'not_found'; message: string };

/** replace_all 迭代轮次上限（防御极端场景的平方开销） */
const FUZZY_REPLACE_ALL_MAX_ROUNDS = 1000;

/** 阶梯判定结果的编排期中间形态（hit=可继续替换；stop=迭代终止信号） */
type LadderResolution =
  | Extract<FuzzyEditResolution, { kind: 'replace' | 'ambiguous' | 'not_found' }>
  | { kind: 'hit'; start: number; end: number; matchedOld: string; matchedNew: string; strategy: string }
  | { kind: 'stop' };

/**
 * 把阶梯判定结果翻译为编排期中间形态：
 * - match → hit（携带区间）；
 * - ambiguous 单候选（未达 0.92 接受档）→ not_found + closest；多候选 → ambiguous；
 * - none：迭代已命中过则 stop（结束迭代），首轮即落空则 not_found + closest。
 */
function toLadderResolution(input: {
  outcome: ReturnType<typeof resolveFuzzyLadderMatch>;
  iterated: boolean;
  path: string;
  fileText: string;
  oldString: string;
}): LadderResolution {
  const { outcome, iterated, path, fileText, oldString } = input;
  if (outcome.kind === 'match') {
    return {
      kind: 'hit',
      start: outcome.start,
      end: outcome.end,
      matchedOld: outcome.matchedOld,
      matchedNew: outcome.matchedNew,
      strategy: outcome.strategy,
    };
  }
  if (outcome.kind === 'ambiguous') {
    // info 单候选未达接受档（0.92）：按未命中处理并给 closest；多候选才判歧义
    if (outcome.candidates <= 1) {
      const closest: FuzzyClosestInfo | undefined =
        outcome.startLine !== null
          ? { confidence: outcome.confidence, startLine: outcome.startLine }
          : undefined;
      return {
        kind: 'not_found',
        message: buildFuzzyNotFoundMessage({
          path,
          fileText,
          oldString,
          ...(closest ? { closest } : {}),
        }),
      };
    }
    return {
      kind: 'ambiguous',
      message: buildFuzzyAmbiguousMessage({
        path,
        confidence: outcome.confidence,
        stage: outcome.stage,
        candidates: outcome.candidates,
      }),
    };
  }
  // info none：迭代已命中过 → stop；首轮落空 → not_found（含 closest）
  if (iterated) {
    return { kind: 'stop' };
  }
  return {
    kind: 'not_found',
    message: buildFuzzyNotFoundMessage({
      path,
      fileText,
      oldString,
      ...(outcome.closest ? { closest: outcome.closest } : {}),
    }),
  };
}

/**
 * 阶梯模糊编辑解析（精确/容差落空后的唯一入口）：
 * - replace_all=false：单次判定，命中返回 replace，单候选未达档返回 closest 未命中，
 *   多候选互不压倒返回 ambiguous；
 * - replace_all=true：在原文本上按字符区间迭代命中（已命中区间排除），
 *   过阈候选互不压倒即整体拒绝；零区间回传未命中，有区间回传倒序可应用的区间集。
 */
export function resolveFuzzyEdit(input: {
  fileText: string;
  oldString: string;
  newString: string;
  replaceAll: boolean;
  path: string;
}): FuzzyEditResolution {
  // info 单次路径（replace_all=false）：一次判定直接定型
  if (!input.replaceAll) {
    const resolved = toLadderResolution({
      outcome: resolveFuzzyLadderMatch(input.fileText, input.oldString, input.newString),
      iterated: false,
      path: input.path,
      fileText: input.fileText,
      oldString: input.oldString,
    });
    if (resolved.kind === 'hit') {
      return {
        kind: 'replace',
        matchedOld: resolved.matchedOld,
        matchedNew: resolved.matchedNew,
        strategy: resolved.strategy,
      };
    }
    if (resolved.kind === 'stop') {
      return {
        kind: 'not_found',
        message: buildFuzzyNotFoundMessage({
          path: input.path,
          fileText: input.fileText,
          oldString: input.oldString,
        }),
      };
    }
    return resolved;
  }

  // info 迭代路径（replace_all=true）：原文本上按区间排除逐轮命中，最后倒序一次应用
  const regions: FuzzyReplaceRegion[] = [];
  const excluded: Array<{ start: number; end: number }> = [];
  let strategy = '';
  let lastOutcome: ReturnType<typeof resolveFuzzyLadderMatch> | undefined;
  for (let round = 0; round < FUZZY_REPLACE_ALL_MAX_ROUNDS; round += 1) {
    const outcome = resolveFuzzyLadderMatch(input.fileText, input.oldString, input.newString, {
      excluded,
    });
    lastOutcome = outcome;
    const resolved = toLadderResolution({
      outcome,
      iterated: excluded.length > 0,
      path: input.path,
      fileText: input.fileText,
      oldString: input.oldString,
    });
    if (resolved.kind === 'hit') {
      regions.push({ start: resolved.start, end: resolved.end, text: resolved.matchedNew });
      excluded.push({ start: resolved.start, end: resolved.end });
      if (strategy === '') {
        strategy = resolved.strategy;
      }
      continue;
    }
    if (resolved.kind === 'ambiguous') {
      // info 迭代中出现多候选互不压倒：整体拒绝（未应用任何区间，原子失败）
      return resolved;
    }
    // info stop（已命中后落空）或 not_found（首轮即落空）：结束迭代
    break;
  }
  if (regions.length === 0) {
    // info 零区间：回传首轮未命中话术（含 closest）
    const resolved = toLadderResolution({
      outcome:
        lastOutcome ?? resolveFuzzyLadderMatch(input.fileText, input.oldString, input.newString),
      iterated: false,
      path: input.path,
      fileText: input.fileText,
      oldString: input.oldString,
    });
    if (resolved.kind === 'not_found' || resolved.kind === 'ambiguous') {
      return resolved;
    }
    return {
      kind: 'not_found',
      message: buildFuzzyNotFoundMessage({
        path: input.path,
        fileText: input.fileText,
        oldString: input.oldString,
      }),
    };
  }
  return { kind: 'replace_all', regions, strategy };
}

/**
 * 按字符区间倒序应用模糊全替（区间互不重叠，倒序拼接保证偏移稳定）。
 * @param fileText 原文件全文
 * @param regions 待应用区间集合
 * @returns 替换后的全文
 */
export function applyFuzzyReplaceRegions(
  fileText: string,
  regions: readonly FuzzyReplaceRegion[],
): string {
  const ordered = [...regions].sort((a, b) => b.start - a.start);
  let output = fileText;
  for (const region of ordered) {
    output = output.slice(0, region.start) + region.text + output.slice(region.end);
  }
  return output;
}
