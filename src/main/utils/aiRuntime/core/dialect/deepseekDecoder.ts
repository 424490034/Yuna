/**
 * 深度求索方言内联工具调用增量解码器
 *
 * 口径：
 * - 状态机：outside → section → header → args；区段/调用/分隔标记驱动；
 * - 标记命中与终结门控见扫描内核（重拼写代码态防护、JSON 状态门控、
 *   回退终结符按参数文本处理）；
 * - 流末截断的调用（无分隔符/无终结符）整体丢弃，不产出半截调用。
 */

import type {
  DialectParseResult,
  DialectSegment,
  IncrementalToolCallDecoder,
} from './decoder';
import type { DialectToolCall } from './types';
import { invalidToolCallArguments } from './incompleteCall';
import { advanceCodeState, CODE_OUTSIDE, type TemplateTokenMatch } from './deepseekMarkers';
import {
  canonicalSuffixHold,
  dsPartialLength,
  DS_CALL_BEGIN,
  DS_CALL_END,
  DS_HEADER_TOKENS,
  DS_OUTSIDE_TOKENS,
  DS_SECTION_BEGIN,
  DS_SECTION_END,
  DS_SECTION_TOKENS,
  findDsToken,
  resolveArgsEnd,
  resolveOutsideMatch,
} from './deepseekScan';

/** 解码器状态 */
type State = 'outside' | 'section' | 'header' | 'args';

/** 解析参数 JSON（空参为空对象；失败保留原文并标记 invalid） */
function parseArgs(rawArgs: string): { args: unknown; valid: boolean } {
  const trimmed = rawArgs.trim();
  if (!trimmed) {
    return { args: {}, valid: true };
  }
  try {
    return { args: JSON.parse(trimmed) as unknown, valid: true };
  } catch (error) {
    return { args: invalidToolCallArguments(trimmed, error), valid: false };
  }
}

/**
 * 创建深度求索方言增量解码器
 *
 * @returns 解码器实例（与通用解码器同接口）
 */
export function createDeepSeekToolCallDecoder(): IncrementalToolCallDecoder {
  let buffer = '';
  let state: State = 'outside';
  let inSection = false;
  let name = '';
  /** 当前调用名字后的分隔标记原文（未闭合诊断重建调用块用） */
  let lastSep = '';
  let code = CODE_OUTSIDE;
  const segments: DialectSegment[] = [];
  const calls: DialectToolCall[] = [];
  /** 跨 push 累积的可见文本（与调用同批返回，保持顺序） */
  let pendingText = '';

  /** 输出可见文本并推进代码态 */
  const emitText = (text: string): void => {
    if (!text) {
      return;
    }
    pendingText += text;
    segments.push({ type: 'text', text });
    code = advanceCodeState(code, text);
  };

  /** outside 态：扫描结构标记（重拼写按代码态门控） */
  const consumeOutside = (final: boolean): boolean => {
    while (buffer.length > 0) {
      const { match, holdFrom } = resolveOutsideMatch(code, buffer, DS_OUTSIDE_TOKENS, final);
      // info 闭合未定：从候选处暂留，等待后续块定案
      if (holdFrom !== undefined) {
        emitText(buffer.slice(0, holdFrom));
        buffer = buffer.slice(holdFrom);
        return false;
      }
      if (!match) {
        const hold = final
          ? 0
          : Math.max(canonicalSuffixHold(buffer, DS_OUTSIDE_TOKENS), dsPartialLength(buffer));
        emitText(buffer.slice(0, buffer.length - hold));
        buffer = buffer.slice(buffer.length - hold);
        return false;
      }
      emitText(buffer.slice(0, match.index));
      buffer = buffer.slice(match.index + match.raw.length);
      if (match.token === DS_SECTION_BEGIN) {
        inSection = true;
        state = 'section';
        return true;
      }
      if (match.token === DS_CALL_BEGIN) {
        inSection = false;
        state = 'header';
        return true;
      }
      // info 无主 close 标记为结构残渣，丢弃
    }
    return false;
  };

  /** section 态：等待调用开始或区段结束 */
  const consumeSection = (final: boolean): boolean => {
    while (buffer.length > 0) {
      // info 剥离前导空白但先探测：空白属于布局还是正文由后续块决定
      const indent = buffer.length - buffer.trimStart().length;
      const rest = buffer.slice(indent);
      const lead = findDsToken(rest, DS_SECTION_TOKENS);
      if (lead && lead.index === 0) {
        buffer = rest.slice(lead.raw.length);
        if (lead.token === DS_SECTION_END) {
          inSection = false;
          state = 'outside';
          return true;
        }
        if (lead.token === DS_CALL_BEGIN) {
          state = 'header';
          return true;
        }
        continue;
      }
      if (lead) {
        // info 标记前的内容是模型误写入区段的正文，照常输出
        emitText(rest.slice(0, lead.index));
        buffer = rest.slice(lead.index);
        continue;
      }
      if (!final && dsPartialLength(rest) === rest.length) {
        return false;
      }
      if (final && rest.length === 0) {
        buffer = '';
        return true;
      }
      // info 区段内其余内容按可见正文输出（截尾空白留待定案）
      const next = rest.indexOf('<', 1);
      const run = buffer.slice(0, next === -1 ? buffer.length : indent + next);
      const prose = run.trimEnd();
      emitText(prose);
      buffer = buffer.slice(prose.length);
      if (!final && prose.length === 0) {
        return false;
      }
    }
    return false;
  };

  /** header 态：名字 → 分隔标记 */
  const consumeHeader = (final: boolean): boolean => {
    const sep = findDsToken(buffer, DS_HEADER_TOKENS);
    if (!sep) {
      if (final) {
        // info 流末截断的调用：整体丢弃
        buffer = '';
        state = inSection ? 'section' : 'outside';
      }
      return false;
    }
    name = buffer.slice(0, sep.index).trim();
    lastSep = sep.raw;
    buffer = buffer.slice(sep.index + sep.raw.length);
    state = 'args';
    return true;
  };

  /** args 态：终结候选 + JSON 状态门控 */
  const consumeArgs = (final: boolean): boolean => {
    const { end, rawArgs } = resolveArgsEnd(buffer);
    if (!end) {
      if (final) {
        // info 流末截断但名字已定：收敛为诊断哨兵调用，不丢调用
        if (name) {
          const call: DialectToolCall = {
            name,
            args: invalidToolCallArguments(
              `${DS_CALL_BEGIN}${name}${lastSep}${buffer}`,
              new Error('Incomplete in-band tool call'),
            ),
            valid: false,
          };
          calls.push(call);
          segments.push({ type: 'call', call });
        }
        buffer = '';
        name = '';
        lastSep = '';
      }
      return false;
    }
    emitCall(end, rawArgs);
    return true;
  };

  /** 产出调用并按终结标记切换状态（仅调用自身 close 随调用消耗） */
  const emitCall = (end: TemplateTokenMatch, rawArgs: string): void => {
    const parsed = parseArgs(rawArgs);
    calls.push({ name, args: parsed.args, valid: parsed.valid });
    segments.push({ type: 'call', call: calls[calls.length - 1]! });
    buffer = buffer.slice(end.index + (end.token === DS_CALL_END ? end.raw.length : 0));
    if (end.token === DS_SECTION_END) {
      inSection = false;
      state = 'outside';
    } else if (end.token === DS_CALL_BEGIN) {
      state = 'header';
    } else {
      state = inSection ? 'section' : 'outside';
    }
    name = '';
    lastSep = '';
  };

  /** 按状态推进缓冲，产出本批结论 */
  const consume = (final: boolean): DialectParseResult => {
    let progress = true;
    while (progress && buffer.length > 0) {
      const before = buffer;
      if (state === 'outside') {
        progress = consumeOutside(final);
      } else if (state === 'section') {
        progress = consumeSection(final);
      } else if (state === 'header') {
        progress = consumeHeader(final);
      } else {
        progress = consumeArgs(final);
      }
      // info 状态推进但缓冲未动 → 防空转退出
      if (progress && buffer === before && buffer.length > 0) {
        progress = false;
      }
    }
    const text = pendingText;
    pendingText = '';
    return {
      calls: calls.splice(0, calls.length),
      text,
      incomplete: state !== 'outside' && !final,
      segments: segments.splice(0, segments.length),
    };
  };

  return {
    push(chunk: string): DialectParseResult {
      buffer += chunk;
      return consume(false);
    },
    flush(): DialectParseResult {
      const result = consume(true);
      state = 'outside';
      inSection = false;
      return result;
    },
    buffered(): string {
      return buffer;
    },
  };
}
