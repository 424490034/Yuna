/**
 * 深度求索方言扫描内核（标记注册、候选命中与终结判定）
 *
 * 口径：
 * - 标记识别兼容宿主转写的重拼写（下标符→下划线、竖线部分缺失）；
 * - outside 命中受代码态门控：正文代码（反引号）内的重拼写按文字处理，
 *   未闭合先暂留，段落定案后要么恢复为标记、要么整体按正文放行；
 * - 参数终结门控：规范 close 恒终结；回退终结符（区段 close、下一调用 open）
 *   只在参数不是未闭合 JSON 前缀时终结，否则按参数文本保留。
 */

import { classifyJsonPrefix } from './jsonPrefix';
import {
  advanceCodeState,
  findTemplateToken,
  inlineSpanCloses,
  templateTokenPartialLength,
  TemplateTokenRegistry,
  type CodeState,
  type TemplateTokenMatch,
} from './deepseekMarkers';

/** 区段开始 */
export const DS_SECTION_BEGIN = '<｜tool▁calls▁begin｜>';
/** 区段结束 */
export const DS_SECTION_END = '<｜tool▁calls▁end｜>';
/** 调用开始 */
export const DS_CALL_BEGIN = '<｜tool▁call▁begin｜>';
/** 调用结束 */
export const DS_CALL_END = '<｜tool▁call▁end｜>';
/** 名字与参数分隔 */
export const DS_ARG_SEPARATOR = '<｜tool▁sep｜>';

/** 全部结构标记（重拼写识别范围） */
export const DS_REGISTRY = new TemplateTokenRegistry([
  DS_SECTION_BEGIN,
  DS_SECTION_END,
  DS_CALL_BEGIN,
  DS_CALL_END,
  DS_ARG_SEPARATOR,
]);

/** outside 态可命中的标记 */
export const DS_OUTSIDE_TOKENS = new Set([DS_SECTION_BEGIN, DS_SECTION_END, DS_CALL_BEGIN, DS_CALL_END]);
/** section 态可命中的标记 */
export const DS_SECTION_TOKENS = new Set([DS_SECTION_BEGIN, DS_SECTION_END, DS_CALL_BEGIN]);
/** header 态等待的分隔标记 */
export const DS_HEADER_TOKENS = new Set([DS_ARG_SEPARATOR]);
/** args 态的终结候选 */
export const DS_ARGS_TERMINATORS = new Set([DS_CALL_END, DS_SECTION_END, DS_CALL_BEGIN]);

/** 找缓冲内最早的候选标记（含重拼写） */
export function findDsToken(
  buffer: string,
  accepted: ReadonlySet<string>,
  from = 0,
): TemplateTokenMatch | undefined {
  return findTemplateToken(buffer, DS_REGISTRY, accepted, from);
}

/** 规范标记集合（字面量最早命中） */
export function findEarliestCanonical(
  text: string,
  tokens: ReadonlySet<string>,
): TemplateTokenMatch | undefined {
  let best: TemplateTokenMatch | undefined;
  for (const token of tokens) {
    const index = text.indexOf(token);
    if (index < 0) {
      continue;
    }
    if (!best || index < best.index) {
      best = { token, raw: token, index };
    }
  }
  return best;
}

/** 缓冲尾部与规范标记前缀重叠的长度 */
export function canonicalSuffixHold(buffer: string, tokens: ReadonlySet<string>): number {
  let hold = 0;
  for (const token of tokens) {
    const maxProbe = Math.min(token.length - 1, buffer.length);
    for (let length = maxProbe; length > 0; length -= 1) {
      if (token.startsWith(buffer.slice(buffer.length - length))) {
        hold = Math.max(hold, length);
        break;
      }
    }
  }
  return hold;
}

/** 缓冲尾部仍可补全为标记拼写的暂留长度 */
export function dsPartialLength(buffer: string): number {
  return templateTokenPartialLength(buffer, DS_REGISTRY);
}

/** 解析代码态中的围栏长度（run 未结算时按结算规则归一） */
export function resolveFence(state: CodeState): number {
  if (state.run === 0) {
    return state.fence;
  }
  if (state.fence === 0) {
    return state.run;
  }
  return state.run === state.fence ? 0 : state.fence;
}

/** outside 命中解析结论 */
export interface OutsideResolution {
  /** 命中的标记（规范拼写或判定为标记的重拼写） */
  match?: TemplateTokenMatch;
  /** 闭合未定时从该下标起暂留 */
  holdFrom?: number;
}

/**
 * outside 态命中解析：重拼写候选按代码态分流
 *
 * @param code 已输出正文的代码态
 * @param buffer 待扫描缓冲
 * @param accepted 允许命中的标记集合
 * @param final 是否流末
 * @returns 命中/暂留结论
 */
export function resolveOutsideMatch(
  code: CodeState,
  buffer: string,
  accepted: ReadonlySet<string>,
  final: boolean,
): OutsideResolution {
  const literal = findEarliestCanonical(buffer, accepted);
  let candidate = findDsToken(buffer, accepted);
  while (
    candidate &&
    candidate.raw !== candidate.token &&
    (!literal || candidate.index < literal.index)
  ) {
    const codeHere = advanceCodeState(code, buffer.slice(0, candidate.index));
    const fence = resolveFence(codeHere);
    // info 无代码包裹 → 重拼写按真实标记恢复
    if (fence === 0) {
      break;
    }
    if (fence < 3) {
      const closes = inlineSpanCloses(
        buffer.slice(candidate.index + candidate.raw.length),
        fence,
        final,
      );
      // info 闭合与否未定 → 从候选处暂留，等待后续块定案
      if (closes === undefined) {
        return { holdFrom: candidate.index };
      }
      // info 片段未闭合（渲染为正文）→ 标记按真实标记恢复
      if (!closes) {
        break;
      }
    }
    // info 围栏代码内或行内片段已闭合 → 标记是正文，跳过继续找
    candidate = findDsToken(buffer, accepted, candidate.index + candidate.raw.length);
  }
  if (candidate && (!literal || candidate.index < literal.index)) {
    return { match: candidate };
  }
  return literal ? { match: literal } : {};
}

/** 参数终结判定结论 */
export interface ArgsEndResolution {
  /** 终结候选（undefined 表示缓冲内无有效终结） */
  end?: TemplateTokenMatch;
  /** 终结前的参数原文 */
  rawArgs: string;
}

/**
 * 参数终结判定：规范 close 恒终结；其余候选按 JSON 状态门控
 *
 * @param buffer 待扫描缓冲
 * @returns 终结判定结论
 */
export function resolveArgsEnd(buffer: string): ArgsEndResolution {
  let rawArgs = '';
  for (
    let candidate = findDsToken(buffer, DS_ARGS_TERMINATORS);
    candidate;
    candidate = findDsToken(buffer, DS_ARGS_TERMINATORS, candidate.index + candidate.raw.length)
  ) {
    rawArgs = buffer.slice(0, candidate.index);
    // info 规范 close 恒终结；其余候选在参数仍为未闭合 JSON 前缀时按参数文本保留
    const isCanonicalClose = candidate.token === DS_CALL_END && candidate.raw === DS_CALL_END;
    if (isCanonicalClose || classifyJsonPrefix(rawArgs.trim()) !== 'prefix') {
      return { end: candidate, rawArgs };
    }
  }
  return { rawArgs };
}
