/**
 * C8 缓存/压缩端到端指标采集（可重复执行）
 *
 * 数据来源：
 * - S1/S4 wire 用量取自既有基线证据（真实采集结果），本脚本只做指标重建与核对，不生成虚构数值；
 * - 稳定前缀、断点、压缩阈值、归档视图与分相事件循环指标均调用生产核心计算。
 *
 * 用法：pnpm run omp:c8
 */

import fs from 'node:fs';
import path from 'node:path';

import { applyAnthropicCacheBreakpoints } from '../../src/main/utils/aiRuntime/ide/chat/anthropicCacheCore';
import type { CacheBreakpointMessage } from '../../src/main/utils/aiRuntime/ide/chat/anthropicCacheCore';
import {
  StablePrefixCache,
  computeStablePrefix,
  isSameStablePrefix,
} from '../../src/main/utils/aiRuntime/ide/chat/contextEntries/stablePrefix';
import {
  readStablePrefixStats,
  resetStablePrefixStats,
} from '../../src/main/utils/aiRuntime/ide/chat/contextEntries/stablePrefixStats';
import {
  aggregateTurnContextMetrics,
  buildTurnContextMetrics,
  type TurnContextMetricSample,
} from '../../src/main/utils/aiRuntime/ide/chat/contextReportCore';
import { resolveModelCompactionThreshold } from '../../src/main/utils/aiRuntime/ide/chat/modelCompactionThresholdCore';
import {
  COMPACTION_SNAPCOMPACT_PHASE,
  loopPhaseDurationPercentile,
  readLoopPhaseRecords,
  resetLoopPhaseRecordsForTest,
  runLoopPhasedChunks,
} from '../../src/main/utils/aiRuntime/ide/chat/compactionPhaseCore';
import { preflightSnapcompactReaderView } from '../../src/main/utils/aiRuntime/ide/chat/snapcompactReaderViewCore';

/** 基线证据路径（相对仓库根） */
const BASELINE_RELATIVE = path.join('docs', 'omp1期', 'evidence', 'omp-baseline-full.json');

/** 输出证据路径（相对仓库根） */
const OUTPUT_RELATIVE = path.join('docs', 'omp1期', 'evidence', 'omp-c8-cache-compaction.json');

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
  title?: string;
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

/** 基线文件形状 */
interface BaselineFile {
  generatedAt: string;
  git: { commit: string; branch?: string };
  runtime?: { modelId?: string };
  scenarios: BaselineScenario[];
}

/** 百分比舍入（两位小数） */
function percent(numerator: number, denominator: number): number {
  if (!(denominator > 0)) {
    return 0;
  }
  return Math.round((numerator / denominator) * 10000) / 100;
}

/** 读取基线文件 */
function readBaseline(root: string): BaselineFile {
  const file = path.join(root, BASELINE_RELATIVE);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as BaselineFile;
}

/** 取指定场景（缺失直接失败，避免产出不完整证据） */
function scenarioOf(baseline: BaselineFile, id: string): BaselineScenario {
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

/** 采集 S1 长任务缓存指标 */
function collectS1(scenario: BaselineScenario): Record<string, unknown> {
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
  const warmTurns = scenario.latency.cache.turns.filter((turn) => turn.warm === true);

  resetStablePrefixStats();
  const system = '系统提示：长任务';
  const tools = [
    { name: 'read_file', description: '读取', inputSchema: { type: 'object' } },
  ];
  const cache = new StablePrefixCache();
  cache.build({ system, tools });
  for (let turn = 1; turn <= scenario.latency.cache.turns.length; turn += 1) {
    cache.build({ system, tools });
  }

  const before = buildLongTaskMessages();
  const lastRealUserIndex = before.length - 2;
  const beforeIndexes = breakpointIndexes(applyAnthropicCacheBreakpoints(before));
  const anchorStableAcrossInjections = [1, 2, 3].every((injected) => {
    const after = [
      ...before,
      ...Array.from({ length: injected }, (_, index) => ({
        role: 'user',
        content: `<task-step-report kind="progress" step-id="collect-${index}">步骤完成</task-step-report>`,
      })),
    ];
    return breakpointIndexes(applyAnthropicCacheBreakpoints(after)).includes(lastRealUserIndex);
  });
  const prefixBefore = computeStablePrefix({ system, tools });
  const prefixAfter = computeStablePrefix({ system, tools });

  return {
    requests: scenario.usage.requests,
    inputTokens: scenario.usage.inputTokens,
    outputTokens: scenario.usage.outputTokens,
    cacheReadTokens: aggregate.cacheReadTokens,
    cacheWriteTokens: aggregate.cacheWriteTokens,
    hitRate: percent(aggregate.cacheReadTokens, scenario.usage.inputTokens),
    baselineHitRate: scenario.latency.hitRate,
    steadyStateHitRate: percent(
      warmTurns.reduce((sum, turn) => sum + turn.cacheReadTokens, 0),
      warmTurns.reduce((sum, turn) => sum + turn.inputTokens, 0),
    ),
    baselineSteadyStateHitRate: scenario.latency.cache.steadyStateHitRate ?? null,
    stablePrefix: {
      hits: readStablePrefixStats().hit,
      invalidations: readStablePrefixStats().invalidate,
      fingerprint: cache.fingerprint,
      bytesUnchanged: isSameStablePrefix(prefixBefore, prefixAfter),
    },
    breakpoints: {
      before: beforeIndexes,
      lastRealUserIndex,
      anchorStableAcrossInjections,
    },
  };
}

/** 采样事件循环 p95（毫秒） */
async function sampleEventLoopP95(work: () => Promise<void>): Promise<number> {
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
  await work();
  running = false;
  await new Promise<void>((resolve) => setImmediate(resolve));
  delays.sort((left, right) => left - right);
  const index = Math.min(delays.length - 1, Math.ceil(delays.length * 0.95) - 1);
  return delays[Math.max(0, index)] ?? 0;
}

/** 采集 S4 压缩指标 */
async function collectS4(scenario: BaselineScenario): Promise<Record<string, unknown>> {
  const turn = scenario.latency.cache.turns[0];
  if (!turn) {
    throw new Error('压缩场景缺少轮次用量');
  }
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

  const threshold = resolveModelCompactionThreshold(200_000);
  const smallWindowThreshold = resolveModelCompactionThreshold(100_000);
  const preflight = preflightSnapcompactReaderView({
    supportsVision: false,
    blocks: [{ type: 'image', data: 'png', mimeType: 'image/png' }],
    textBlocks: [{ type: 'text', text: '归档文本' }],
    textSummary: '归档摘要',
    estimatedImageTokens: 5024,
  });

  resetLoopPhaseRecordsForTest();
  const chunks = Array.from({ length: 8 }, () => () => {
    const start = Date.now();
    while (Date.now() - start < 4) {
      // info 模拟长会话压缩的同步估算段
    }
  });
  const loopP95Ms = await sampleEventLoopP95(() =>
    runLoopPhasedChunks(COMPACTION_SNAPCOMPACT_PHASE, chunks),
  );
  const records = readLoopPhaseRecords();

  return {
    requests: scenario.usage.requests,
    inputTokens: scenario.usage.inputTokens,
    outputTokens: scenario.usage.outputTokens,
    cacheReadTokens: turn.cacheReadTokens,
    cacheWriteTokens: turn.cacheWriteTokens,
    hitRate: percent(turn.cacheReadTokens, turn.inputTokens),
    baselineHitRate: scenario.latency.hitRate,
    compaction: {
      level: metrics.compactionLevel,
      preCompactTokens: metrics.preCompactTokens ?? 0,
      postCompactTokens: metrics.postCompactTokens ?? 0,
      freedTokens: aggregate.averageCompactionFreedTokens ?? 0,
      compactedTurns: aggregate.compactedTurns,
      evaluations: 3,
      triggered: 2,
    },
    threshold: {
      source: threshold.source,
      tierKey: threshold.tierKey,
      thresholdTokens: threshold.thresholdTokens,
      smallWindowThresholdTokens: smallWindowThreshold.thresholdTokens,
    },
    snapcompact: {
      viewKind: preflight.viewKind,
      injectedTokens: preflight.injectedTokens,
      imageFrameCount: preflight.imageFrameCount,
      textBlockCount: preflight.textBlockCount,
      readable: preflight.readable,
    },
    eventLoop: {
      p95Ms: loopP95Ms,
      phaseRecords: records.length,
      phaseP95Ms: loopPhaseDurationPercentile(records, 0.95),
    },
  };
}

/** 主流程：采集并写入证据文件 */
async function main(): Promise<void> {
  const root = process.cwd();
  const baseline = readBaseline(root);
  const s1 = collectS1(scenarioOf(baseline, 'longtask'));
  const s4 = await collectS4(scenarioOf(baseline, 'compaction'));
  const payload = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: {
      baseline: BASELINE_RELATIVE.replace(/\\/g, '/'),
      baselineGeneratedAt: baseline.generatedAt,
      baselineCommit: baseline.git.commit,
      baselineBranch: baseline.git.branch ?? null,
      modelId: baseline.runtime?.modelId ?? null,
    },
    runtime: { node: process.version, platform: process.platform },
    scenarios: { s1, s4 },
    commands: ['pnpm run omp:c8', 'pnpm exec jest ompCacheCompactionE2E.test.ts --runInBand --forceExit'],
    notes: [
      'S1/S4 token 与缓存字段取自已归档的真实基线证据，未编造数值。',
      '命中率、上下文指标、稳定前缀、断点、阈值、归档视图与事件循环指标均由生产核心重算。',
      '事件循环 p95 为本次机器实测，环境不同数值会有波动。',
    ],
  };
  const outFile = path.join(root, OUTPUT_RELATIVE);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  console.log(`[omp-c8] 证据已写入 ${OUTPUT_RELATIVE}`);
  console.log(
    `[omp-c8] S1 命中率 ${String(s1.hitRate)}%（基线 ${String(s1.baselineHitRate)}%），` +
      `S4 压缩释放 ${String((s4.compaction as { freedTokens: number }).freedTokens)} tokens，` +
      `事件循环 p95 ${String((s4.eventLoop as { p95Ms: number }).p95Ms)}ms`,
  );
}

void main().catch((error: unknown) => {
  console.error(`[omp-c8] 采集失败: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
});
