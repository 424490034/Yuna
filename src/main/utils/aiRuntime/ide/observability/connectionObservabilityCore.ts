/**
 * connectionObservabilityCore — LSP / SSH / DAP 连接与诊断错误观测窗口。
 *
 * 口径：
 * - 失败按「表面 + 错误类别」计数，重连与降级分别计数；
 * - 样本只保留类别、阶段与恢复标记，不落错误原文与凭据；
 * - 窗口有界，长会话不无限增长。
 */

import {
  classifyConnectionError,
  type ConnectionErrorClassification,
  type ConnectionErrorKind,
  type ConnectionSurface,
} from './connectionErrorClassifyCore';

/** 观测样本上限 */
export const CONNECTION_OBSERVATION_LIMIT = 500;

/** 单次观测样本（不含原文凭据） */
interface ConnectionSample {
  /** 连接表面 */
  surface: ConnectionSurface;
  /** 阶段（建连/请求/重启等） */
  stage?: string;
  /** 错误类别 */
  kind: ConnectionErrorKind;
  /** 是否重连成功 */
  recovered: boolean;
}

/** 观测快照 */
export interface ConnectionObservabilitySnapshot {
  /** 失败总数 */
  failures: number;
  /** 按表面统计的失败数 */
  failuresBySurface: Record<string, number>;
  /** 按「表面/类别」统计的失败数 */
  failuresByKind: Record<string, number>;
  /** 按表面统计的重连成功数 */
  recoveriesBySurface: Record<string, number>;
  /** 按表面统计的降级数（缺依赖/权限拒绝等） */
  degradationsBySurface: Record<string, number>;
  /** 最近一次失败归因（不含错误原文） */
  lastFailure?: ConnectionErrorClassification & { at: number; stage?: string };
}

/** 有界样本窗口 */
const samples: ConnectionSample[] = [];

/** 按表面统计的重连成功数 */
const recoveries: Record<string, number> = {};

/** 按表面统计的降级数 */
const degradations: Record<string, number> = {};

/** 最近失败归因 */
let lastFailure: (ConnectionErrorClassification & { at: number; stage?: string }) | undefined;

/** 追加样本并保持窗口有界 */
function pushSample(sample: ConnectionSample): void {
  samples.push(sample);
  if (samples.length > CONNECTION_OBSERVATION_LIMIT) {
    samples.splice(0, samples.length - CONNECTION_OBSERVATION_LIMIT);
  }
}

/**
 * 记录一次连接失败。
 * @param input 连接表面、错误与阶段
 * @returns 归因结果
 */
export function recordConnectionFailure(input: {
  /** 连接表面 */
  surface: ConnectionSurface;
  /** 错误值 */
  error: unknown;
  /** 阶段标签 */
  stage?: string;
}): ConnectionErrorClassification {
  const classification = classifyConnectionError({
    surface: input.surface,
    error: input.error,
  });
  pushSample({
    surface: classification.surface,
    kind: classification.kind,
    recovered: false,
    ...(input.stage ? { stage: input.stage } : {}),
  });
  if (classification.degraded) {
    degradations[classification.surface] = (degradations[classification.surface] ?? 0) + 1;
  }
  lastFailure = {
    ...classification,
    at: Date.now(),
    ...(input.stage ? { stage: input.stage } : {}),
  };
  return classification;
}

/**
 * 记录一次重连/重建成功。
 * @param input 连接表面
 */
export function recordConnectionRecovery(input: { surface: ConnectionSurface }): void {
  recoveries[input.surface] = (recoveries[input.surface] ?? 0) + 1;
}

/**
 * 记录一次能力降级（缺依赖、权限拒绝等不可自动恢复的失败）。
 * @param input 连接表面与原因标签
 */
export function recordConnectionDegradation(input: {
  /** 连接表面 */
  surface: ConnectionSurface;
  /** 原因标签（不含凭据） */
  reason: string;
}): void {
  degradations[input.surface] = (degradations[input.surface] ?? 0) + 1;
  if (input.reason) {
    pushSample({ surface: input.surface, kind: 'unknown', recovered: false, stage: 'degraded' });
  }
}

/** 读取观测快照（只读拷贝） */
export function readConnectionObservabilitySnapshot(): ConnectionObservabilitySnapshot {
  const failuresBySurface: Record<string, number> = {};
  const failuresByKind: Record<string, number> = {};
  let failures = 0;
  for (const sample of samples) {
    if (sample.recovered || sample.stage === 'degraded') {
      continue;
    }
    failures += 1;
    failuresBySurface[sample.surface] = (failuresBySurface[sample.surface] ?? 0) + 1;
    const key = `${sample.surface}/${sample.kind}`;
    failuresByKind[key] = (failuresByKind[key] ?? 0) + 1;
  }
  return {
    failures,
    failuresBySurface,
    failuresByKind,
    recoveriesBySurface: { ...recoveries },
    degradationsBySurface: { ...degradations },
    ...(lastFailure ? { lastFailure: { ...lastFailure } } : {}),
  };
}

/** 清空观测窗口（测试/会话重置） */
export function resetConnectionObservability(): void {
  samples.length = 0;
  for (const key of Object.keys(recoveries)) {
    delete recoveries[key];
  }
  for (const key of Object.keys(degradations)) {
    delete degradations[key];
  }
  lastFailure = undefined;
}
