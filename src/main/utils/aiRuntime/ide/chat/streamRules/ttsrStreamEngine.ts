/**
 * 流规则状态机
 *
 * 每个流独立维护追加缓冲与规则游标：模式可跨增量块匹配，
 * 命中位置单调前进以避免重复命中；输出滞留少量尾部字符，
 * 让跨块的替换动作发生在文本真正下发之前。
 */
import { buildTtsrCorrectionInstruction } from './ttsrCorrectionText';
import { scanTtsrRule } from './ttsrRuleScanner';
import { toolScopesAllow } from './ttsrToolScopeCore';
import {
  TTSR_STREAM_EXCERPT_MAX_CHARS,
  TTSR_STREAM_MAX_CORRECTIONS,
  type CompiledTtsrStreamRule,
  type TtsrAstMatcher,
  type TtsrAstSnapshotInput,
  type TtsrStreamDecision,
  type TtsrStreamMatch,
  type TtsrStreamNotice,
  type TtsrStreamSource,
  type TtsrStreamTelemetryEvent,
} from './ttsrRuleTypes';
import {
  createRuleRuntime,
  createStreamRuntime,
  type RuleRuntime,
  type StreamRuntime,
} from './ttsrStreamState';

/** 单次投喂输入 */
export interface TtsrStreamPushInput {
  /** 流隔离标识 */
  streamKey: string;
  /** 流来源 */
  source: TtsrStreamSource;
  /** 增量文本 */
  delta: string;
  /** 工具名（tool 源用于细粒度作用域判定） */
  toolName?: string;
  /** 工具目标文件路径（tool 源用于文件后缀 glob 判定） */
  filePath?: string;
  /** 是否流结束（结束会冲刷滞留尾部） */
  final?: boolean;
  /** 中断纠偏当前尝试次数（缺省 1） */
  correctionAttempt?: number;
  /** 中断纠偏次数上限（缺省内置上限） */
  correctionMaxAttempts?: number;
}

/** 状态机选项 */
export interface TtsrStreamEngineOptions {
  /** 已编译规则 */
  rules: readonly CompiledTtsrStreamRule[];
  /** 输出滞留字符数 */
  holdbackChars: number;
  /** 单流缓冲上限 */
  maxBufferChars: number;
  /** ast-grep 匹配器（缺省不做结构匹配） */
  astMatcher?: TtsrAstMatcher;
  /** 遥测回调 */
  onTelemetry?: (event: TtsrStreamTelemetryEvent) => void;
}

/** 空决策 */
function emptyDecision(text: string): TtsrStreamDecision {
  return { text, matches: [], notices: [], interrupt: false };
}

/** 流规则状态机 */
export class TtsrStreamRuleEngine {
  /** 已编译规则 */
  readonly #rules: readonly CompiledTtsrStreamRule[];
  /** 实际输出滞留量（覆盖最长模式跨度） */
  readonly #holdbackChars: number;
  /** 单流缓冲上限 */
  readonly #maxBufferChars: number;
  /** ast-grep 匹配器 */
  readonly #astMatcher?: TtsrAstMatcher;
  /** 遥测回调 */
  readonly #onTelemetry?: (event: TtsrStreamTelemetryEvent) => void;
  /** 活跃流 */
  readonly #streams = new Map<string, StreamRuntime>();
  /** 本轮已触发过 once 规则的规则名（跨正文/思考/工具流） */
  readonly #firedOnce = new Set<string>();
  /** 结构快照去重（流标识 → 上次快照） */
  readonly #lastAstSnapshots = new Map<string, string>();

  constructor(options: TtsrStreamEngineOptions) {
    this.#rules = options.rules;
    this.#holdbackChars = options.holdbackChars;
    this.#maxBufferChars = options.maxBufferChars;
    this.#astMatcher = options.astMatcher;
    this.#onTelemetry = options.onTelemetry;
  }

  /** 当前活跃流数 */
  get activeStreamCount(): number {
    return this.#streams.size;
  }

  /** 投喂一个增量并返回可下发文本与命中 */
  push(input: TtsrStreamPushInput): TtsrStreamDecision {
    const state = this.#getStream(input.streamKey);
    if (state.overflowed) {
      if (input.final) {
        this.#streams.delete(input.streamKey);
      }
      return emptyDecision(input.delta);
    }
    if (state.interrupted) {
      if (input.final) {
        this.#streams.delete(input.streamKey);
      }
      return emptyDecision('');
    }
    state.buffer += input.delta;
    if (state.buffer.length > this.#maxBufferChars) {
      return this.#overflow(state, input);
    }
    const matches: TtsrStreamMatch[] = [];
    const notices: TtsrStreamNotice[] = [];
    for (const rule of this.#rules) {
      if (!rule.scopes.has(input.source) || rule.question || rule.patterns.length === 0) {
        continue;
      }
      // info tool 源按工具名/文件后缀细粒度作用域过滤（路径未知的增量延后到落定冲刷补判）
      if (input.source === 'tool' && !toolScopesAllow(rule.toolScopes, input.toolName, input.filePath)) {
        continue;
      }
      if (rule.repeat === 'once' && this.#firedOnce.has(rule.name)) {
        this.#emit({
          kind: 'repeat_suppressed',
          ruleName: rule.name,
          streamKey: input.streamKey,
          source: input.source,
          action: rule.action,
        });
        continue;
      }
      const runtime = this.#getRuleRuntime(state, rule);
      const scanned = scanTtsrRule({
        state,
        rule,
        runtime,
        source: input.source,
        onTelemetry: (event) => this.#emit(event),
      });
      matches.push(...scanned.matches);
      notices.push(...scanned.notices);
      if (scanned.matches.length > 0 && rule.repeat === 'once') {
        this.#firedOnce.add(rule.name);
      }
      if (state.interrupted) {
        break;
      }
    }
    return this.#emitDecision({
      state,
      push: input,
      matches,
      notices,
      holdbackChars: this.#resolveHoldback(input.source),
    });
  }

  /**
   * 投喂工具快照并执行 ast-grep 结构匹配
   * @param input 快照与关联文件信息
   * @returns 命中与校正提示（可中断）
   */
  async pushAstSnapshot(input: TtsrAstSnapshotInput): Promise<TtsrStreamDecision> {
    if (!this.#astMatcher) {
      return emptyDecision('');
    }
    const snapshot = input.snapshot;
    if (snapshot.trim().length === 0) {
      return emptyDecision('');
    }
    // info 相同快照不重复跑结构匹配（工具参数常只变无关字段）
    if (this.#lastAstSnapshots.get(input.streamKey) === snapshot) {
      return emptyDecision('');
    }
    this.#lastAstSnapshots.set(input.streamKey, snapshot);
    const matches: TtsrStreamMatch[] = [];
    const notices: TtsrStreamNotice[] = [];
    for (const rule of this.#rules) {
      if (
        !rule.scopes.has('tool') ||
        rule.astPatterns.length === 0 ||
        !toolScopesAllow(rule.toolScopes, input.toolName, input.filePath)
      ) {
        continue;
      }
      if (rule.repeat === 'once' && this.#firedOnce.has(rule.name)) {
        continue;
      }
      let matched = false;
      try {
        matched = await this.#astMatcher({
          snapshot,
          patterns: rule.astPatterns,
          ...(input.filePath ? { filePath: input.filePath } : {}),
          ...(input.toolName ? { toolName: input.toolName } : {}),
        });
      } catch {
        this.#emit({
          kind: 'rule_degraded',
          ruleName: rule.name,
          streamKey: input.streamKey,
          source: 'tool',
          reason: '结构匹配失败，已跳过',
        });
        continue;
      }
      if (!matched) {
        continue;
      }
      const action = rule.action === 'replace' ? 'warn' : rule.action;
      const match: TtsrStreamMatch = {
        ruleName: rule.name,
        action,
        excerpt: snapshot.slice(0, TTSR_STREAM_EXCERPT_MAX_CHARS),
        start: -1,
        end: -1,
        applied: false,
        ...(rule.action === 'replace' ? { reason: '结构命中不支持替换，降级为提示' } : {}),
      };
      matches.push(match);
      notices.push({
        ruleName: rule.name,
        action,
        excerpt: match.excerpt,
        correction: rule.correction ?? `请遵守规则「${rule.name}」，修正后继续。`,
        ...(match.reason ? { reason: match.reason } : {}),
      });
      if (rule.repeat === 'once') {
        this.#firedOnce.add(rule.name);
      }
      this.#emit({
        kind: 'match',
        ruleName: rule.name,
        streamKey: input.streamKey,
        source: 'tool',
        action,
        excerpt: match.excerpt,
      });
    }
    if (matches.some((match) => match.action === 'interrupt')) {
      const interruptNotices = notices.filter((notice) => notice.action === 'interrupt');
      return {
        text: '',
        matches,
        notices,
        interrupt: true,
        interruptCorrection: buildTtsrCorrectionInstruction({
          notices: interruptNotices,
          attempt: input.correctionAttempt ?? 1,
          maxAttempts: input.correctionMaxAttempts ?? TTSR_STREAM_MAX_CORRECTIONS,
        }),
      };
    }
    return { text: '', matches, notices, interrupt: false };
  }

  /** 清空单条流状态 */
  resetStream(streamKey: string): void {
    this.#streams.delete(streamKey);
    this.#lastAstSnapshots.delete(streamKey);
  }

  /** 清空全部流状态（每轮一次触发抑制保持不变） */
  resetAll(): void {
    this.#streams.clear();
    this.#lastAstSnapshots.clear();
  }

  /** 取或创建流状态 */
  #getStream(streamKey: string): StreamRuntime {
    const existing = this.#streams.get(streamKey);
    if (existing) {
      return existing;
    }
    const created = createStreamRuntime(streamKey);
    this.#streams.set(streamKey, created);
    return created;
  }

  /** 计算来源级滞留窗口（覆盖该来源所有启用规则的最长模式跨度） */
  #resolveHoldback(source: TtsrStreamSource): number {
    let holdback = this.#holdbackChars;
    for (const rule of this.#rules) {
      if (rule.scopes.has(source)) {
        holdback = Math.max(holdback, rule.maxPatternChars - 1);
      }
    }
    return holdback;
  }

  /** 取或创建规则运行状态 */
  #getRuleRuntime(state: StreamRuntime, rule: CompiledTtsrStreamRule): RuleRuntime {
    const existing = state.rules.get(rule.name);
    if (existing) {
      return existing;
    }
    const created = createRuleRuntime(rule);
    state.rules.set(rule.name, created);
    return created;
  }

  /** 缓冲超限降级：冲刷现有文本后直通 */
  #overflow(state: StreamRuntime, input: TtsrStreamPushInput): TtsrStreamDecision {
    const text = state.buffer.slice(state.emitted);
    state.buffer = '';
    state.emitted = 0;
    if (!state.overflowed) {
      state.overflowed = true;
      this.#emit({
        kind: 'buffer_overflow',
        streamKey: state.key,
        source: input.source,
        reason: `流缓冲超过 ${this.#maxBufferChars} 字符，规则匹配降级直通`,
      });
    }
    if (input.final) {
      this.#streams.delete(state.key);
    }
    return emptyDecision(text);
  }

  /** 计算本次可下发文本并收口 */
  #emitDecision(input: {
    state: StreamRuntime;
    push: TtsrStreamPushInput;
    matches: TtsrStreamMatch[];
    notices: TtsrStreamNotice[];
    holdbackChars: number;
  }): TtsrStreamDecision {
    const { state, push, matches, notices } = input;
    if (state.interrupted) {
      const interruptStart = matches.reduce(
        (min, match) => Math.min(min, match.start),
        state.buffer.length,
      );
      const cut = Math.max(state.emitted, Math.min(state.buffer.length, interruptStart));
      const text = state.buffer.slice(state.emitted, cut);
      state.emitted = state.buffer.length;
      state.buffer = '';
      if (push.final) {
        this.#streams.delete(state.key);
      }
      const interruptNotices = notices.filter((notice) => notice.action === 'interrupt');
      return {
        text,
        matches,
        notices,
        interrupt: true,
        interruptCorrection: buildTtsrCorrectionInstruction({
          notices: interruptNotices,
          attempt: push.correctionAttempt ?? 1,
          maxAttempts: push.correctionMaxAttempts ?? TTSR_STREAM_MAX_CORRECTIONS,
        }),
      };
    }
    const flushTo = push.final
      ? state.buffer.length
      : Math.max(state.emitted, state.buffer.length - input.holdbackChars);
    const text = state.buffer.slice(state.emitted, flushTo);
    state.emitted = flushTo;
    if (push.final) {
      this.#streams.delete(state.key);
    }
    return { text, matches, notices, interrupt: false };
  }

  /** 发送遥测 */
  #emit(event: TtsrStreamTelemetryEvent): void {
    this.#onTelemetry?.(event);
  }
}
