/**
 * 流规则扫描
 *
 * 对单条流执行非重叠匹配：命中位置单调前进，跨增量块的模式在补齐后触发；
 * 替换动作只允许发生在尚未下发的文本区域，迟到命中降级为提示。
 */
import type {
  CompiledTtsrStreamRule,
  TtsrStreamMatch,
  TtsrStreamNotice,
  TtsrStreamSource,
  TtsrStreamTelemetryEvent,
} from './ttsrRuleTypes';
import { excerptOf, repeatLimit, type RuleRuntime, type StreamRuntime } from './ttsrStreamState';

/** 单条规则扫描结果 */
export interface RuleScanResult {
  /** 命中 */
  matches: TtsrStreamMatch[];
  /** 校正提示 */
  notices: TtsrStreamNotice[];
}

/** 扫描输入 */
export interface RuleScanInput {
  /** 流状态 */
  state: StreamRuntime;
  /** 已编译规则 */
  rule: CompiledTtsrStreamRule;
  /** 规则运行状态 */
  runtime: RuleRuntime;
  /** 当前流来源 */
  source: TtsrStreamSource;
  /** 遥测回调 */
  onTelemetry: (event: TtsrStreamTelemetryEvent) => void;
}

/**
 * 解码工具流中的 JSON 字符串转义（仅用于 warn 匹配，不回写缓冲）。
 * 工具参数以 JSON 文本流入，代码里的引号/换行是 `\"` / `\n`；不解码则带引号或行锚点的规则无法命中。
 * @param text 原始缓冲
 * @returns 解码后的文本
 */
export function decodeToolEscapes(text: string): string {
  return text.replace(/\\(u[0-9a-fA-F]{4}|["\\/bfnrt])/g, (_all, esc: string) => {
    if (esc[0] === 'u') {
      return String.fromCharCode(Number.parseInt(esc.slice(1), 16));
    }
    switch (esc) {
      case '"':
        return '"';
      case '\\':
        return '\\';
      case '/':
        return '/';
      case 'b':
        return '\b';
      case 'f':
        return '\f';
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      default:
        return esc;
    }
  });
}

/** 构造单条校正提示 */
function noticeOf(rule: CompiledTtsrStreamRule, match: TtsrStreamMatch): TtsrStreamNotice {
  const needsCorrection = match.action === 'warn' || match.action === 'interrupt';
  return {
    ruleName: rule.name,
    action: match.action,
    excerpt: match.excerpt,
    ...(needsCorrection
      ? { correction: rule.correction ?? `请遵守规则「${rule.name}」，修正后继续。` }
      : {}),
    ...(match.reason ? { reason: match.reason } : {}),
  };
}

/** 发送单条遥测 */
function emitMatch(input: RuleScanInput, match: TtsrStreamMatch): void {
  input.onTelemetry({
    kind: 'match',
    ruleName: input.rule.name,
    streamKey: input.state.key,
    source: input.source,
    action: match.action,
    excerpt: match.excerpt,
    ...(match.reason ? { reason: match.reason } : {}),
  });
}

/**
 * 扫描单条规则
 *
 * @param input 流 / 规则 / 运行状态与遥测回调
 * @returns 命中与校正提示
 */
export function scanTtsrRule(input: RuleScanInput): RuleScanResult {
  const { state, rule, runtime } = input;
  const matches: TtsrStreamMatch[] = [];
  const notices: TtsrStreamNotice[] = [];
  const limit = repeatLimit(rule.repeat);
  for (const regex of runtime.regexes) {
    regex.lastIndex = Math.max(0, runtime.lastEnd - rule.maxPatternChars);
    while (!state.interrupted) {
      const found = regex.exec(state.buffer);
      if (!found) {
        break;
      }
      if (found[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      const start = found.index;
      const end = start + found[0].length;
      if (end <= runtime.lastEnd) {
        continue;
      }
      if (runtime.fires >= limit) {
        runtime.lastEnd = end;
        input.onTelemetry({
          kind: 'repeat_suppressed',
          ruleName: rule.name,
          streamKey: state.key,
          source: input.source,
          action: rule.action,
          excerpt: excerptOf(found[0]),
        });
        break;
      }
      const late = rule.action === 'replace' && start < state.emitted;
      const match: TtsrStreamMatch = {
        ruleName: rule.name,
        action: late ? 'warn' : rule.action,
        excerpt: excerptOf(found[0]),
        start,
        end,
        applied: false,
        ...(late ? { reason: '命中已输出区域，替换降级为提示' } : {}),
      };
      if (late) {
        input.onTelemetry({
          kind: 'late_match',
          ruleName: rule.name,
          streamKey: state.key,
          source: input.source,
          action: 'warn',
          excerpt: match.excerpt,
          reason: match.reason,
        });
      }
      if (match.action === 'replace') {
        const replacement = rule.replacement ?? '';
        state.buffer = `${state.buffer.slice(0, start)}${replacement}${state.buffer.slice(end)}`;
        match.applied = true;
        // info 续扫起点跳过替换文本，避免替换结果被同一规则再次命中
        const nextIndex = start + replacement.length;
        runtime.lastEnd = nextIndex;
        runtime.fires += 1;
        matches.push(match);
        notices.push(noticeOf(rule, match));
        emitMatch(input, match);
        regex.lastIndex = nextIndex;
        if (runtime.fires >= limit) {
          break;
        }
        continue;
      }
      runtime.lastEnd = end;
      runtime.fires += 1;
      matches.push(match);
      notices.push(noticeOf(rule, match));
      emitMatch(input, match);
      if (match.action === 'interrupt') {
        state.interrupted = true;
        break;
      }
      if (runtime.fires >= limit) {
        break;
      }
    }
    if (state.interrupted) {
      break;
    }
  }
  // info 工具流是 JSON 转义文本：原始缓冲未命中时，对解码文本再扫一次（仅 warn，不回写缓冲）
  if (
    matches.length === 0 &&
    !state.interrupted &&
    input.source === 'tool' &&
    rule.action === 'warn' &&
    runtime.fires < limit
  ) {
    const decoded = decodeToolEscapes(state.buffer);
    if (decoded !== state.buffer) {
      for (const regex of runtime.regexes) {
        regex.lastIndex = 0;
        const found = regex.exec(decoded);
        if (!found || found[0].length === 0) {
          continue;
        }
        const match: TtsrStreamMatch = {
          ruleName: rule.name,
          action: 'warn',
          excerpt: excerptOf(found[0]),
          start: found.index,
          end: found.index + found[0].length,
          applied: false,
          reason: 'tool-stream-decoded',
        };
        runtime.fires += 1;
        matches.push(match);
        notices.push(noticeOf(rule, match));
        emitMatch(input, match);
        break;
      }
    }
  }
  return { matches, notices };
}
