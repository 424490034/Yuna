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
  TTSR_JUDGE_THRESHOLD,
  TTSR_STREAM_DEFAULT_HOLDBACK_CHARS,
  TTSR_STREAM_DEFAULT_MAX_BUFFER_CHARS,
  TTSR_STREAM_EXCERPT_MAX_CHARS,
  type TtsrAstMatcher,
  type TtsrAstSnapshotInput,
  type TtsrJudge,
  type TtsrJudgeOutputInput,
  type TtsrRuleCompileIssue,
  type TtsrStreamDecision,
  type TtsrStreamMatch,
  type TtsrStreamNotice,
  type TtsrStreamRuleConfig,
  type TtsrStreamSource,
  type TtsrStreamStats,
  type TtsrStreamTelemetryEvent,
} from './ttsrRuleTypes';

export { TTSR_STREAM_MAX_CORRECTIONS } from './ttsrRuleTypes';
export { buildTtsrCorrectionInstruction } from './ttsrCorrectionText';
export type {
  TtsrAstMatchInput,
  TtsrAstMatcher,
  TtsrAstSnapshotInput,
  TtsrJudge,
  TtsrJudgeInput,
  TtsrJudgeOutputInput,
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
  /** ast-grep 匹配器（缺省不做结构匹配） */
  astMatcher?: TtsrAstMatcher;
  /** 判官（缺省不做完成后判定） */
  judge?: TtsrJudge;
}

/** 流规则协调器 */
export interface TtsrStreamCoordinator {
  /** 是否启用 */
  readonly enabled: boolean;
  /** 投喂增量 */
  push: (input: TtsrStreamPushInput) => TtsrStreamDecision;
  /** 投喂工具快照并执行结构匹配 */
  pushAstSnapshot: (input: TtsrAstSnapshotInput) => Promise<TtsrStreamDecision>;
  /** 对完成输出执行判官规则 */
  judgeOutput: (input: TtsrJudgeOutputInput) => Promise<TtsrStreamDecision>;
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
  /** 结构命中 */
  astMatches: number;
  /** 判官命中 */
  judgedMatches: number;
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
    astMatches: 0,
    judgedMatches: 0,
  };
  const handleTelemetry = (event: TtsrStreamTelemetryEvent): void => {
    if (event.kind === 'match') {
      stats.matches += 1;
      if (event.action === 'replace') {
        stats.replacements += 1;
      }
      if (event.source === 'tool') {
        stats.astMatches += 1;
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
          ...(options.astMatcher ? { astMatcher: options.astMatcher } : {}),
          onTelemetry: handleTelemetry,
        })
      : undefined;
  // info 判官规则每轮最多一次（按规则名跨回复/工具输出）
  const judgedFired = new Set<string>();
  const judgeOutput = async (input: TtsrJudgeOutputInput): Promise<TtsrStreamDecision> => {
    const source = input.source ?? 'text';
    if (!engine || !options.judge) {
      return passthrough('');
    }
    const matches: TtsrStreamMatch[] = [];
    const notices: TtsrStreamNotice[] = [];
    const content = input.content.trim();
    if (content.length === 0) {
      return passthrough('');
    }
    for (const rule of compiled.rules) {
      if (!rule.question || !rule.scopes.has(source) || judgedFired.has(rule.name)) {
        continue;
      }
      let score = 0;
      try {
        score = await options.judge({
          question: rule.question,
          content,
          subject: input.subject,
        });
      } catch {
        handleTelemetry({
          kind: 'rule_degraded',
          ruleName: rule.name,
          source,
          reason: '判官调用失败，已跳过',
        });
        continue;
      }
      if (!Number.isFinite(score) || score < TTSR_JUDGE_THRESHOLD) {
        continue;
      }
      judgedFired.add(rule.name);
      stats.judgedMatches += 1;
      const excerpt = content.slice(0, TTSR_STREAM_EXCERPT_MAX_CHARS);
      const match: TtsrStreamMatch = {
        ruleName: rule.name,
        action: 'warn',
        excerpt,
        start: -1,
        end: -1,
        applied: false,
      };
      matches.push(match);
      notices.push({
        ruleName: rule.name,
        action: 'warn',
        excerpt,
        correction: rule.correction ?? `请遵守规则「${rule.name}」，修正后继续。`,
      });
      handleTelemetry({
        kind: 'match',
        ruleName: rule.name,
        source,
        action: 'warn',
        excerpt,
        reason: `判官判定命中（${input.subject}）`,
      });
    }
    return { text: '', matches, notices, interrupt: false };
  };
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
    pushAstSnapshot: async (input) =>
      engine ? await engine.pushAstSnapshot(input) : passthrough(''),
    judgeOutput,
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
      astMatches: stats.astMatches,
      judgedMatches: stats.judgedMatches,
    }),
    hasRulesForSource: (source) => compiled.rules.some((rule) => rule.scopes.has(source)),
  };
}
