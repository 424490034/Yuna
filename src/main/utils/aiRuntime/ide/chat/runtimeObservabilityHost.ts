/**
 * 运行时观测宿主：事件总线 + 剖析器 + 成本归因
 *
 * 口径：
 * - 事件总线保留最近事件，供调试包与问题复盘读取；
 * - 剖析器按轮记录耗时，供慢请求定位；
 * - 成本归因按模型/会话/用途拆分用量与金额（单价解析链路与来源标记见 turnPriceResolution）。
 */

import { createEventBus, type EventBus } from '../../core/eventBusCore';
import { createProfiler, type ProfileAggregate, type ProfileSpan, type Profiler } from '../../core/profilerCore';
import { buildDebugBundle, type DebugBundle } from '../../core/debugBundleCore';
import { buildDegradedDebugBundle } from '../../core/debugBundleStoreCore';
import { writeDebugBundleToDir } from '../../core/debugBundleFileStore';
import { createDebugBundleArchive } from '../../core/debugBundleArchive';
import {
  attributeCosts,
  type CostAttributionResult,
  type CostUsageSample,
  type ModelPrice,
} from '../stats/costAttributionCore';
import { resolveTurnPrice } from './turnPriceResolution';
import { buildUsageErrorFields } from './usageErrorCore';
import { loadHostEnvironmentTelemetry } from '../hostEnvironmentSnapshot';
import { createUsageLedger } from './usageLedgerCore';
import {
  IncrementalJsonlTail,
  type TailReadResult,
} from '../../observability/activityTail';
import { aiLogger } from '../../../logger';
import {
  clearTurnError,
  readLastTurnError,
  readLastTurnSummary,
  rememberTurnEnd,
  rememberTurnError,
  type RuntimeTurnEndPayload,
} from '../../core/runtimeTurnSummaryStore';

export { readLastTurnSummary } from '../../core/runtimeTurnSummaryStore';
export type { RuntimeTurnSummary } from '../../core/runtimeTurnSummaryStore';

/** 事件总线实例 */
export const runtimeEvents: EventBus = createEventBus({ recentLimit: 300 });

// info 内置订阅者：标记 chat.turn.end 为已处理，并保留最近一轮摘要
runtimeEvents.on<RuntimeTurnEndPayload>('chat.turn.end', (payload) => {
  rememberTurnEnd(payload);
});

/** 剖析器实例 */
export const runtimeProfiler: Profiler = createProfiler({ limit: 500 });

/** 发布运行时事件 */
export function emitRuntimeEvent(event: string, payload: unknown): number {
  return runtimeEvents.emit(event, payload);
}

/** 开始一个剖析 span，返回结束函数 */
export function beginRuntimeSpan(
  name: string,
  tags?: Record<string, string | number | boolean>,
): (endTags?: Record<string, string | number | boolean>) => ProfileSpan {
  return runtimeProfiler.start(name, tags);
}

/** 成本归因输入 */
export interface TurnUsageInput {
  /** 模型 id */
  modelId: string;
  /** 会话 id */
  threadId: string;
  /** 用量（输入/输出/缓存读取/缓存写入） */
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    /** 缓存写入 token（可选，缺省 0） */
    cacheWriteTokens?: number;
  };
  /** 用途，缺省 turn */
  purpose?: string;
  /** 模型单价表（设置域回落源），缺省空表（金额记 0） */
  prices?: Readonly<Record<string, ModelPrice>>;
  /** 本轮耗时（毫秒，可选） */
  durationMs?: number;
  /** 失败时的原始错误（可选；归因事件保留截断后的错误信息） */
  error?: unknown;
  /** 逻辑用量去重键（同一轮重入/补账只归因一次；缺省不启用去重） */
  usageKey?: string;
}

/** 归因事件去重账本（容量覆盖长会话轮次与子代理轮次） */
const turnUsageLedger = createUsageLedger();

/**
 * 记录一轮用量并发布事件，返回成本归因结论
 *
 * 带 usageKey 的重复调用只返回本次归因结果，不再重复发布归因事件。
 */
export function recordTurnUsage(input: TurnUsageInput): CostAttributionResult {
  const errorFields = buildUsageErrorFields(input.error);
  // info 失败轮次记录错误摘要供调试包使用；成功轮次清空陈旧错误
  if (errorFields?.errorMessage) rememberTurnError(input.threadId, errorFields.errorMessage);
  else if (input.error === undefined) clearTurnError(input.threadId);
  const sample: CostUsageSample = {
    modelId: input.modelId,
    threadId: input.threadId,
    purpose: input.purpose ?? 'turn',
    ...input.usage,
    ...(errorFields ?? {}),
  };
  const resolution = resolveTurnPrice({ modelId: input.modelId, inputTokens: input.usage.inputTokens, prices: input.prices });
  const result = attributeCosts(
    [sample],
    resolution.price ? { [input.modelId]: resolution.price } : {},
    resolution.options,
  );
  // info 同键重复归因：只返回结论，不重复发布事件与日志
  if (input.usageKey && !turnUsageLedger.claim(input.usageKey)) {
    return result;
  }
  emitRuntimeEvent('chat.usage', {
    modelId: input.modelId,
    threadId: input.threadId,
    purpose: sample.purpose,
    inputTokens: result.total.inputTokens,
    outputTokens: result.total.outputTokens,
    cacheReadTokens: result.total.cacheReadTokens,
    cost: result.total.cost,
    durationMs: input.durationMs,
    priceSource: resolution.source,
    ...(errorFields ?? {}),
  });
  aiLogger.debug(
    `[runtime-observability] 轮次用量: thread=${input.threadId} model=${input.modelId} in=${result.total.inputTokens} out=${result.total.outputTokens} cost=${result.total.cost} price=${resolution.source}`,
  );
  return result;
}

/** 读取最近运行时事件（时间正序） */
export function readRecentRuntimeEvents(): ReturnType<EventBus['recent']> {
  return runtimeEvents.recent();
}

/** 读取剖析记录（时间正序） */
export function readRuntimeSpans(): ProfileSpan[] {
  return runtimeProfiler.records();
}

/** 读取剖析聚合（按名称） */
export function readRuntimeProfileAggregate(): ProfileAggregate[] {
  return runtimeProfiler.aggregate();
}

/** 活动尾流读取器（按文件维护字节偏移与行窗口） */
const activityTailReader = new IncrementalJsonlTail({ maxLines: 200 });

/**
 * 读取活动尾流窗口（子 agent transcript 增量）
 *
 * @param transcriptPath transcript 文件绝对路径
 * @returns 行窗口、重置标记与新增行数
 */
export async function readRuntimeActivityTail(
  transcriptPath: string,
): Promise<TailReadResult> {
  const result = await activityTailReader.readWindow(transcriptPath);
  // info 读取动作写入事件总线，供调试包与问题复盘追踪
  emitRuntimeEvent('activity.tail.read', {
    transcriptPath,
    added: result.added,
    lines: result.lines.length,
    reset: result.reset,
  });
  return result;
}

/** 丢弃指定 transcript 的尾流读取状态（会话结束/文件删除） */
export function forgetRuntimeActivityTail(transcriptPath: string): void {
  activityTailReader.forget(transcriptPath);
}

/** 调试包落盘目录环境变量（未设置即关闭） */
export const RUNTIME_DEBUG_DIR_ENV = 'YUNA_RUNTIME_DEBUG_DIR';

/** 运行时调试包输入 */
export interface RuntimeDebugBundleInput {
  /** 会话 id */
  threadId: string;
  /** 模型 id */
  modelId: string;
  /** 本轮用量与归因（可选） */
  usage?: unknown;
  /** 显式错误列表（可选；自动并入最近一次轮次错误） */
  errors?: readonly unknown[];
  /** 备注（可选） */
  notes?: readonly string[];
  /** 输出目录（缺省回落到环境变量指定目录） */
  dir?: string;
  /** 会话 JSONL 路径（提供时进入归档） */
  sessionFile?: string;
  /** 会话产物目录（提供时进入归档） */
  artifactsDir?: string;
  /** 日志目录（提供时按上限采集日志尾） */
  logsDir?: string;
  /** 是否生成 tar.gz；提供会话/日志来源时默认开启 */
  archive?: boolean;
}

/** 是否启用调试包落盘 */
export function isRuntimeDebugEnabled(): boolean {
  return Boolean(process.env[RUNTIME_DEBUG_DIR_ENV]?.trim());
}

/**
 * 落盘运行时调试包（事件 + 剖析 + 用量 + 错误，敏感内容自动脱敏）
 *
 * @param input 调试包输入
 * @returns 落盘路径；未启用或完全失败时返回 null
 */
export async function writeRuntimeDebugBundle(
  input: RuntimeDebugBundleInput,
): Promise<string | null> {
  const dir = input.dir?.trim() || process.env[RUNTIME_DEBUG_DIR_ENV]?.trim();
  if (!dir) {
    return null;
  }
  const summary = readLastTurnSummary(input.threadId);
  const lastError = readLastTurnError(input.threadId);
  const summaryNotes = summary
    ? [
        `lastTurn.durationMs=${summary.durationMs}`,
        `lastTurn.inputTokens=${summary.inputTokens}`,
        `lastTurn.outputTokens=${summary.outputTokens}`,
        `lastTurn.cost=${summary.cost}`,
      ]
    : [];
  let bundle: DebugBundle;
  try {
    const environment = await loadHostEnvironmentTelemetry();
    bundle = buildDebugBundle({
      versions: { app: process.env.npm_package_version ?? 'unknown', node: process.version },
      environment,
      events: readRecentRuntimeEvents(),
      spans: readRuntimeProfileAggregate(),
      usage: input.usage,
      errors: [...(input.errors ?? []), ...(lastError ? [lastError] : [])],
      notes: [`thread=${input.threadId}`, `model=${input.modelId}`, ...summaryNotes, ...(input.notes ?? [])],
    });
  } catch {
    // info 组装失败时降级为最小包，仍走统一脱敏
    bundle = buildDegradedDebugBundle({ reason: 'assemble-failed' });
  }
  const shouldArchive =
    input.archive === true || Boolean(input.sessionFile || input.logsDir || input.artifactsDir);
  if (shouldArchive) {
    const archived = await createDebugBundleArchive({
      dir,
      threadId: input.threadId,
      bundle,
      ...(input.sessionFile ? { sessionFile: input.sessionFile } : {}),
      ...(input.artifactsDir ? { artifactsDir: input.artifactsDir } : {}),
      ...(input.logsDir ? { logsDir: input.logsDir } : {}),
    });
    if (archived.degraded) {
      aiLogger.warn(
        `[runtime-observability] 调试包归档降级: thread=${input.threadId} path=${archived.path ?? 'none'}`,
      );
    }
    for (const warning of archived.warnings) {
      aiLogger.warn(`[runtime-observability] 调试包归档告警: ${warning}`);
    }
    return archived.path;
  }
  const result = await writeDebugBundleToDir({ dir, threadId: input.threadId, bundle });
  if (result.degraded) {
    aiLogger.warn(
      `[runtime-observability] 调试包降级落盘: thread=${input.threadId} path=${result.path ?? 'none'}`,
    );
  }
  return result.path;
}
