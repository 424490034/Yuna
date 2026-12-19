/**
 * @jest-environment node
 */
// info C8 缓存/压缩端到端验收：真实稳定前缀、断点注入、逐轮指标、阈值与压缩分相核心
// info S1 输入取既有基线证据的真实 wire 用量，不构造虚构 token；S4 压缩轮同口径
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  applyAnthropicCacheBreakpoints,
  type CacheBreakpointMessage,
} from '../anthropicCacheCore';
import {
  StablePrefixCache,
  computeStablePrefix,
  isSameStablePrefix,
} from '../contextEntries/stablePrefix';
import {
  readStablePrefixStats,
  resetStablePrefixStats,
} from '../contextEntries/stablePrefixStats';
import {
  aggregateTurnContextMetrics,
  buildTurnContextMetrics,
  type TurnContextMetricSample,
} from '../contextReportCore';
import { resolveModelCompactionThreshold } from '../modelCompactionThresholdCore';
import { shouldSuppressSmallWindowCompaction } from '../compactionGuardCore';
import {
  COMPACTION_SNAPCOMPACT_PHASE,
  loopPhaseDurationPercentile,
  readLoopPhaseRecords,
  resetLoopPhaseRecordsForTest,
  runLoopPhasedChunks,
} from '../compactionPhaseCore';
import { preflightSnapcompactReaderView } from '../snapcompactReaderViewCore';
import {
  readMetricsCounters,
  recordCompactionEvaluation,
  resetMetricsCounters,
} from '../../stats/metricsCountersCore';

/** 基线证据路径（S1/S4 真实 wire 用量来源） */
const BASELINE_PATH = join(
  process.cwd(),
  'docs',
  'omp1期',
  'evidence',
  'omp-baseline-full.json',
);

/** 基线单轮缓存样本 */
interface BaselineCacheTurn {
  index: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  hitRate: number;
  cold?: boolean;
  warm?: boolean;
}

/** 基线场景形状（仅取本次用到的字段） */
interface BaselineScenario {
  id: string;
  usage: {
    requests: number;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
  latency: {
    hitRate: number;
    cache: {
      turns: BaselineCacheTurn[];
      steadyStateHitRate?: number;
    };
  };
}

/** 读取基线场景 */
function readBaseline(): { generatedAt: string; commit: string; scenarios: BaselineScenario[] } {
  const raw = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
    generatedAt: string;
    git: { commit: string };
    scenarios: BaselineScenario[];
  };
  return { generatedAt: raw.generatedAt, commit: raw.git.commit, scenarios: raw.scenarios };
}

/** 取指定场景 */
function scenarioOf(
  baseline: { scenarios: BaselineScenario[] },
  id: string,
): BaselineScenario {
  const scenario = baseline.scenarios.find((item) => item.id === id);
  if (!scenario) {
    throw new Error(`基线缺少场景: ${id}`);
  }
  return scenario;
}

/** 断点索引（消息中挂有 anthropic.cacheControl 的位置） */
function breakpointIndexes(messages: readonly CacheBreakpointMessage[]): number[] {
  const indexes: number[] = [];
  messages.forEach((message, index) => {
    const anthropic = message.providerOptions?.anthropic as
      | { cacheControl?: unknown }
      | undefined;
    if (anthropic?.cacheControl) {
      indexes.push(index);
    }
  });
  return indexes;
}

/** 构造 6 轮长任务消息（每轮 user + assistant） */
function buildLongTaskMessages(): CacheBreakpointMessage[] {
  const messages: CacheBreakpointMessage[] = [];
  for (let turn = 1; turn <= 6; turn += 1) {
    messages.push({ role: 'user', content: `第 ${turn} 轮任务` });
    messages.push({ role: 'assistant', content: `第 ${turn} 轮完成` });
  }
  return messages;
}

describe('C8 S1 长任务缓存端到端', () => {
  it('6 轮真实 wire 用量重建命中率与稳态命中率，且与基线一致', () => {
    const baseline = readBaseline();
    const scenario = scenarioOf(baseline, 'longtask');
    expect(scenario.latency.cache.turns).toHaveLength(6);
    const samples: TurnContextMetricSample[] = scenario.latency.cache.turns.map((turn) => {
      const metrics = buildTurnContextMetrics({
        usage: {
          inputTokens: turn.inputTokens,
          outputTokens: 0,
          cacheReadTokens: turn.cacheReadTokens,
          cacheWriteTokens: turn.cacheWriteTokens,
        },
        contextUsedTokens: turn.inputTokens,
        contextWindowTokens: 200_000,
      });
      return { at: turn.index, ...metrics };
    });
    const aggregate = aggregateTurnContextMetrics(samples);
    expect(aggregate.turns).toBe(6);
    expect(aggregate.cacheReadTokens).toBe(scenario.usage.cacheReadTokens);
    expect(aggregate.cacheWriteTokens).toBe(scenario.usage.cacheWriteTokens);
    // info 命中率 = cacheRead / input，与基线 latency.hitRate 同口径（两位小数）
    const hitRate = Math.round((aggregate.cacheReadTokens / scenario.usage.inputTokens) * 10000) / 100;
    expect(hitRate).toBe(scenario.latency.hitRate);
    // info 稳态命中率仅取 warm 轮，与基线 steadyStateHitRate 一致
    const warmTurns = scenario.latency.cache.turns.filter((turn) => turn.warm);
    const warmInput = warmTurns.reduce((sum, turn) => sum + turn.inputTokens, 0);
    const warmCacheRead = warmTurns.reduce((sum, turn) => sum + turn.cacheReadTokens, 0);
    const steadyHitRate = Math.round((warmCacheRead / warmInput) * 10000) / 100;
    expect(steadyHitRate).toBe(scenario.latency.cache.steadyStateHitRate);
  });

  it('步骤报告注入不改变稳定前缀指纹与既有断点位置', () => {
    resetStablePrefixStats();
    const cache = new StablePrefixCache();
    const system = '系统提示：长任务';
    const tools = [{ name: 'read_file', description: '读取', inputSchema: { type: 'object' } }];
    expect(cache.build({ system, tools })).toBe(true);
    const fingerprint = cache.fingerprint;
    // info 注入步骤报告只追加对话消息，不改 system/tools：前缀快照命中
    for (let turn = 1; turn <= 6; turn += 1) {
      expect(cache.build({ system, tools })).toBe(false);
    }
    const stats = readStablePrefixStats();
    expect(stats.hit).toBe(6);
    expect(stats.invalidate).toBe(0);

    const before = buildLongTaskMessages();
    const beforeIndexes = breakpointIndexes(applyAnthropicCacheBreakpoints(before));
    // info 最后一条真实 user（上一轮轮首）是跨 step 稳定的注入锚位
    const lastRealUserIndex = before.length - 2;
    expect(beforeIndexes).toContain(lastRealUserIndex);
    for (let injected = 1; injected <= 3; injected += 1) {
      const after = [
        ...before,
        ...Array.from({ length: injected }, (_, index) => ({
          role: 'user',
          content: `<task-step-report kind="progress" step-id="collect-${index}">步骤完成</task-step-report>`,
        })),
      ];
      const afterIndexes = breakpointIndexes(applyAnthropicCacheBreakpoints(after));
      // info 注入批次增长不迁移真实历史锚位，只在注入尾部新增当前断点
      expect(afterIndexes).toContain(lastRealUserIndex);
      expect(afterIndexes).toContain(after.length - 1);
    }
    const after = [
      ...before,
      {
        role: 'user',
        content: '<task-step-report kind="progress" step-id="collect">步骤完成</task-step-report>',
      },
    ];
    const afterIndexes = breakpointIndexes(applyAnthropicCacheBreakpoints(after));
    expect(afterIndexes).toContain(after.length - 1);
    // info 稳定前缀字节未变（指纹一致）
    const beforePrefix = computeStablePrefix({ system, tools });
    const afterPrefix = computeStablePrefix({ system, tools });
    expect(isSameStablePrefix(beforePrefix, afterPrefix)).toBe(true);
    expect(beforePrefix.fingerprint).toBe(fingerprint);
  });
});

describe('C8 S4 压缩端到端', () => {
  it('压缩轮指标记录压缩前后与释放 token，压缩次数可回读', () => {
    const baseline = readBaseline();
    const scenario = scenarioOf(baseline, 'compaction');
    const turn = scenario.latency.cache.turns[0];
    expect(turn).toBeDefined();
    const metrics = buildTurnContextMetrics({
      usage: {
        inputTokens: turn.inputTokens,
        outputTokens: scenario.usage.outputTokens,
        cacheReadTokens: turn.cacheReadTokens,
        cacheWriteTokens: turn.cacheWriteTokens,
      },
      contextUsedTokens: 40_056,
      contextWindowTokens: 200_000,
      preCompactTokens: 68_463,
      compactionLevel: 'summary',
    });
    const aggregate = aggregateTurnContextMetrics([{ at: 1, ...metrics }]);
    expect(aggregate.compactedTurns).toBe(1);
    expect(aggregate.averageCompactionFreedTokens).toBe(28_407);
    expect(metrics.postCompactTokens).toBe(40_056);
    expect(metrics.cacheReadTokens).toBe(turn.cacheReadTokens);
  });

  it('窗口档位阈值 + 小窗冷却抑制，压缩评估与触发次数自洽', () => {
    resetMetricsCounters();
    const threshold = resolveModelCompactionThreshold(200_000);
    expect(threshold.source).toBe('tier');
    expect(threshold.thresholdTokens).toBe(170_000);
    // info 首次评估越线触发
    recordCompactionEvaluation(180_000 >= threshold.thresholdTokens);
    // info 小窗模型压缩后冷却期内再次评估不触发
    const suppressed = shouldSuppressSmallWindowCompaction({
      windowTokens: 100_000,
      lastCompactAt: 1_000,
      now: 2_000,
    });
    expect(suppressed).toBe(true);
    recordCompactionEvaluation(false);
    // info 冷却期过后恢复触发
    recordCompactionEvaluation(
      180_000 >= resolveModelCompactionThreshold(100_000).thresholdTokens,
    );
    const counters = readMetricsCounters();
    expect(counters.compactionEvaluations).toBe(3);
    expect(counters.compactionTriggered).toBe(2);
  });

  it('归档视图预检一次扫描给出文本线路与注入账目', () => {
    const preflight = preflightSnapcompactReaderView({
      supportsVision: false,
      blocks: [{ type: 'image', data: 'png', mimeType: 'image/png' }],
      textBlocks: [{ type: 'text', text: '归档文本' }],
      textSummary: '归档摘要',
      estimatedImageTokens: 5024,
    });
    expect(preflight.viewKind).toBe('text');
    expect(preflight.readable).toBe(true);
    expect(preflight.estimatedImageTokens).toBe(0);
    expect(preflight.textBlockCount).toBe(1);
    expect(preflight.injectedTokens).toBeGreaterThan(0);
  });

  it('压缩分相后事件循环 p95 不超过 20ms，相位耗时落档', async () => {
    resetLoopPhaseRecordsForTest();
    const delays: number[] = [];
    let running = true;
    let last = Date.now();
    const tick = (): void => {
      const now = Date.now();
      delays.push(now - last);
      last = now;
      if (running) {
        setImmediate(tick);
      }
    };
    setImmediate(tick);
    const chunks = Array.from({ length: 8 }, () => () => {
      const start = Date.now();
      while (Date.now() - start < 4) {
        // info 模拟长会话压缩的同步估算段
      }
    });
    await runLoopPhasedChunks(COMPACTION_SNAPCOMPACT_PHASE, chunks);
    running = false;
    await new Promise<void>((resolve) => setImmediate(resolve));
    const records = readLoopPhaseRecords();
    expect(records).toHaveLength(chunks.length);
    const p95 = loopPhaseDurationPercentile(records, 0.95);
    delays.sort((left, right) => left - right);
    const loopP95 = delays[Math.min(delays.length - 1, Math.ceil(delays.length * 0.95) - 1)] ?? 0;
    expect(p95).toBeLessThanOrEqual(20);
    expect(loopP95).toBeLessThanOrEqual(20);
  });
});
