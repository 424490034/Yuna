/**
 * modelResolveCore — IDE 模型解析纯核心（候选排序 + 凭据感知回退编排 + 子代理思考档位开关）。
 *
 * 服务层（ideChatService）解析链为「显式 id → 默认模型 → 配置表顺序」，本模块提供：
 *  - 候选排序：把显式 id / 默认模型提前，其余模型按配置顺序兜底；
 *  - 凭据感知回退：候选解析失败且失败原因为「无凭据」时继续尝试下一候选，
 *    全部失败返回聚合错误（列出各模型与失败原因），降级成功回调通知调用方记日志；
 *  - 子代理思考档位合并：设置档对该模型显式关闭思考（off）时忽略调用方传入的档位。
 *
 * 零运行时依赖（仅类型依赖 thinkingProviderOptionsCore），供 ideChatService 与单测共享。
 */

import { coerceIdeThinkingLevel } from './thinkingProviderOptionsCore';
import type { IdeThinkingLevel } from './thinkingProviderOptionsCore';

/** 解析期失败类别（credential-missing 为唯一可自动恢复触发回退的类别） */
export type ModelResolveFailureKind =
  | 'credential-missing'
  | 'provider-missing'
  | 'request-name-missing'
  | 'no-entry';

/** 单候选解析失败详情 */
export interface ModelResolveAttemptFailure {
  /** 失败类别（编排据此判定是否继续回退） */
  kind: ModelResolveFailureKind;
  /** 面向用户的失败原因文案（聚合错误直接拼装） */
  reason: string;
}

/** 候选排序入参 */
export interface CredentialCandidateOrderParams {
  /** 调用方显式指定的模型条目 id（可为空/不存在于配置表） */
  explicitModelId?: string;
  /** 设置档默认模型条目 id */
  defaultModelId?: string;
  /** 模型条目 id 集合（按设置配置顺序） */
  entryIds: readonly string[];
}

/**
 * 构建凭据感知回退的候选顺序：
 * 显式 id → 默认模型 → 其余条目按配置顺序；去重保序；不存在的 id 不进入候选。
 */
export function buildCredentialAwareCandidateOrder(
  params: CredentialCandidateOrderParams,
): string[] {
  const seen = new Set<string>();
  const entryList: string[] = [];
  // info 配置表条目清洗：去空白、去重、保序
  for (const raw of params.entryIds) {
    const id = raw.trim();
    if (id === '' || seen.has(id)) {
      continue;
    }
    seen.add(id);
    entryList.push(id);
  }
  const head: string[] = [];
  // info 显式 id 与默认模型按优先级提前（仅当确实存在于配置表，防止注入虚构候选）
  for (const head0 of [params.explicitModelId, params.defaultModelId]) {
    const trimmed = head0?.trim();
    if (trimmed && seen.has(trimmed) && !head.includes(trimmed)) {
      head.push(trimmed);
    }
  }
  return [...head, ...entryList.filter((id) => !head.includes(id))];
}

/** 编排入参（泛型为单候选解析成功产出类型） */
export interface CredentialFallbackOrchestrateParams<T> {
  /** 有序候选模型条目 id */
  candidates: readonly string[];
  /** 条目 id → 展示名（聚合错误文案用） */
  displayNameOf: (entryId: string) => string;
  /** 候选全为空时的错误文案（保持服务层现有空配置语义） */
  noCandidateError: string;
  /** 单候选解析尝试（服务层注入完整解析） */
  attempt: (
    entryId: string,
  ) => { ok: true; value: T } | { ok: false; failure: ModelResolveAttemptFailure };
  /** 降级成功回调（from=首选候选，to=实际选中候选；用于记录降级日志） */
  onDegraded?: (info: { fromId: string; toId: string }) => void;
}

/** 编排产出：成功附带是否降级与选中候选；失败携带错误文案 */
export type CredentialFallbackOutcome<T> =
  | { ok: true; value: T; degraded: boolean; selectedId: string }
  | { ok: false; error: string };

/**
 * 凭据感知回退编排：
 * 首选候选失败且非「无凭据」→ 立即失败（显式指定模型存在但配置损坏时保持现有失败语义）；
 * 失败为「无凭据」（或失败者非首选候选）→ 记录原因继续尝试下一候选；
 * 全部失败返回聚合错误（列出已尝试模型与各自原因）。
 */
export function orchestrateCredentialFallback<T>(
  params: CredentialFallbackOrchestrateParams<T>,
): CredentialFallbackOutcome<T> {
  if (params.candidates.length === 0) {
    return { ok: false, error: params.noCandidateError };
  }
  const failures: string[] = [];
  for (let index = 0; index < params.candidates.length; index += 1) {
    const candidateId = params.candidates[index];
    const result = params.attempt(candidateId);
    if (result.ok) {
      // info 首选即成功无降级；降级成功时通知调用方记录日志
      if (index > 0) {
        params.onDegraded?.({ fromId: params.candidates[0], toId: candidateId });
      }
      return { ok: true, value: result.value, degraded: index > 0, selectedId: candidateId };
    }
    // info 首选候选的非凭据失败不属于可自动恢复场景：保持现有失败语义直接返回
    if (index === 0 && result.failure.kind !== 'credential-missing') {
      return { ok: false, error: result.failure.reason };
    }
    failures.push(`模型「${params.displayNameOf(candidateId)}」：${result.failure.reason}`);
  }
  return {
    ok: false,
    error:
      `模型解析失败：所有配置模型均不可用，已依次尝试 —— ${failures.join('；')}。` +
      '请检查对应提供商的 API Key 与模型请求名称配置',
  };
}

/** 子代理思考档位合并入参 */
export interface SubagentThinkingLevelParams {
  /** 设置档该模型的原始档位值（models.thinkingByModelId[entryId]；undefined=未配置） */
  settingRawLevel: unknown;
  /** 调用方（子代理定义/任务参数）传入的档位（空串=未指定） */
  definedLevel: string;
  /** 解析链兜底档位（设置档 coerce 后，未配置时为缺省档） */
  fallbackLevel: IdeThinkingLevel;
}

/**
 * 子代理思考档位合并（effort 开关语义）：
 * 设置档对该模型显式为 off（思考开关关闭）→ 忽略调用方传入的 effort，以设置档为准；
 * 其余情况（开关开启或未配置）维持现有覆盖顺序：调用方档位优先，解析链档位兜底。
 */
export function resolveEffectiveSubagentThinkingLevel(
  params: SubagentThinkingLevelParams,
): IdeThinkingLevel {
  // info 设置档显式关闭思考是明确的用户意图：调用方（子代理定义）不得越权开启
  if (params.settingRawLevel === 'off') {
    return 'off';
  }
  // info 与服务层现有合法性判定同口径（不 trim；coerce 后与原值恒等即合法）
  if (
    params.definedLevel &&
    coerceIdeThinkingLevel(params.definedLevel) === params.definedLevel
  ) {
    return coerceIdeThinkingLevel(params.definedLevel);
  }
  return params.fallbackLevel;
}
