/**
 * 流中规则协调器
 *
 * 负责编译规则、汇总遥测与统计；未开启或没有可用规则时完全直通，
 * 不影响现有流式链路。
 */
import { compileTtsrRules } from './ttsrRuleCompile';
import { TtsrStreamRuleEngine } from './ttsrStreamEngine';
import type { TtsrStreamPushInput } from './ttsrStreamEngine';
import {
  TTSR_STREAM_DEFAULT_HOLDBACK_CHARS,
  TTSR_STREAM_DEFAULT_MAX_BUFFER_CHARS,
  type TtsrRuleCompileIssue,
  type TtsrStreamDecision,
  type TtsrStreamRuleConfig,
  type TtsrStreamSource,
  type TtsrStreamStats,
  type TtsrStreamTelemetryEvent,
} from './ttsrRuleTypes';

export { TTSR_STREAM_MAX_CORRECTIONS } from './ttsrRuleTypes';
export { buildTtsrCorrectionInstruction } from './ttsrCorrectionText';
export type {
  TtsrRuleCompileIssue,
  TtsrStreamAction,
  TtsrStreamDecision,
  TtsrStreamMatch,
  TtsrStreamNotice,
  TtsrStreamRule,
  TtsrStreamRuleConfig,
  TtsrStreamSource,
  TtsrStreamStats,
  TtsrStreamTelemetryEvent,
} from './ttsrRuleTypes';

/** 协调器创建选项 */
export interface CreateTtsrStreamCoordinatorOptions {
  /** 规则配置 */
  config: TtsrStreamRuleConfig;
  /** 遥测回调（误触发 / 降级观测） */
  onTelemetry?: (event: TtsrStreamTelemetryEvent) => void;
}

/** 流规则协调器 */
export interface TtsrStreamCoordinator {
  /** 是否启用 */
  readonly enabled: boolean;
  /** 投喂增量 */
  push: (input: TtsrStreamPushInput) => TtsrStreamDecision;
  /** 重置单条流 */
  resetStream: (streamKey: string) => void;
  /** 重置全部流 */
  resetAll: () => void;
  /** 编译问题 */
  getCompileIssues: () => readonly TtsrRuleCompileIssue[];
  /** 运行统计 */
  getStats: () => TtsrStreamStats;
  /** 指定来源是否存在启用规则 */
  hasRulesForSource: (source: TtsrStreamSource) => boolean;
}

/** 统计累加器 */
interface StatsAccumulator {
  /** 累计命中 */
  matches: number;
  /** 重复抑制 */
  suppressed: number;
  /** 降级 */
  degraded: number;
  /** 替换生效 */
  replacements: number;
  /** 迟到命中 */
  lateMatches: number;
}

/** 直通决策 */
function passthrough(text: string): TtsrStreamDecision {
  return { text, matches: [], notices: [], interrupt: false };
}

/**
 * 创建流规则协调器
 *
 * @param options 规则配置与遥测回调
 * @returns 协调器（关闭时所有投喂原样返回）
 */
export function createTtsrStreamCoordinator(
  options: CreateTtsrStreamCoordinatorOptions,
): TtsrStreamCoordinator {
  const config = options.config;
  const enabled = config.enabled === true;
  const compiled = enabled
    ? compileTtsrRules({
        rules: config.rules ?? [],
        ...(config.allowRules !== undefined ? { allowRules: config.allowRules } : {}),
      })
    : { rules: [], issues: [] };
  const stats: StatsAccumulator = {
    matches: 0,
    suppressed: 0,
    degraded: 0,
    replacements: 0,
    lateMatches: 0,
  };
  const handleTelemetry = (event: TtsrStreamTelemetryEvent): void => {
    if (event.kind === 'match') {
      stats.matches += 1;
      if (event.action === 'replace') {
        stats.replacements += 1;
      }
    } else if (event.kind === 'repeat_suppressed') {
      stats.suppressed += 1;
    } else if (event.kind === 'late_match') {
      stats.lateMatches += 1;
    } else if (event.kind === 'rule_degraded' || event.kind === 'buffer_overflow') {
      stats.degraded += 1;
    }
    options.onTelemetry?.(event);
  };
  const engine =
    enabled && compiled.rules.length > 0
      ? new TtsrStreamRuleEngine({
          rules: compiled.rules,
          holdbackChars: config.holdbackChars ?? TTSR_STREAM_DEFAULT_HOLDBACK_CHARS,
          maxBufferChars: config.maxBufferChars ?? TTSR_STREAM_DEFAULT_MAX_BUFFER_CHARS,
          onTelemetry: handleTelemetry,
        })
      : undefined;
  for (const issue of compiled.issues) {
    handleTelemetry({
      kind: 'rule_degraded',
      ruleName: issue.ruleName,
      reason: `${issue.pattern}: ${issue.reason}`,
    });
  }
  return {
    enabled: engine !== undefined,
    push: (input) => (engine ? engine.push(input) : passthrough(input.delta)),
    resetStream: (streamKey) => engine?.resetStream(streamKey),
    resetAll: () => engine?.resetAll(),
    getCompileIssues: () => compiled.issues,
    getStats: () => ({
      streams: engine?.activeStreamCount ?? 0,
      matches: stats.matches,
      suppressed: stats.suppressed,
      degraded: stats.degraded,
      replacements: stats.replacements,
      lateMatches: stats.lateMatches,
    }),
    hasRulesForSource: (source) => compiled.rules.some((rule) => rule.scopes.has(source)),
  };
}
