// info OMP Provider 模型发现：凭据门控通过后对真实端点拉取模型列表并合并目录
// info 专用协议（Kiro/Devin）需真实账号上下文，无法通用发现时明确返回 skipped

import { listModels, type ApiProtocol, type ModelListItem } from '../listModels';
import {
  mergeOmpProviderCatalog,
  type OmpProviderCatalog,
} from './catalogMerge';
import type { OmpCredentialDecision } from './credentialGate';
import { resolveOmpProviderBaseUrl, type OmpEnv } from './registry';
import type { OmpProviderDefinition } from './types';

// info fetch 注入签名
export type OmpDiscoveryFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

// info 发现入参
export interface OmpModelDiscoveryInput {
  // info Provider 定义
  definition: OmpProviderDefinition;
  // info 凭据门控结论
  credential: OmpCredentialDecision;
  // info 显式端点覆盖
  baseUrl?: string;
  // info 环境变量快照
  env?: OmpEnv;
  // info 上次目录（可选，用于增量保留）
  previousCatalog?: OmpProviderCatalog;
  // info 当前时间（缺省 Date.now）
  now?: number;
  // info fetch 注入
  fetchImpl?: OmpDiscoveryFetch;
  // info 取消信号
  abortSignal?: AbortSignal;
}

// info 发现结论
export interface OmpModelDiscoveryResult {
  // info 结论
  status: 'ok' | 'skipped' | 'failed';
  // info 发现的模型
  models: ModelListItem[];
  // info 合并后的目录（仅 ok 时提供）
  catalog?: OmpProviderCatalog;
  // info 实际使用的端点
  baseUrl?: string;
  // info 跳过原因
  reason?: string;
  // info 失败信息
  error?: string;
}

// info 将发现结果合并为目录
function buildCatalog(
  fresh: readonly ModelListItem[],
  previous: OmpProviderCatalog | undefined,
  now: number,
): OmpProviderCatalog {
  return {
    models: mergeOmpProviderCatalog({ previous, fresh, now }).models,
    updatedAt: now,
  };
}

// info 发现 Provider 模型（无凭据/专用协议返回 skipped，网络失败返回 failed）
export async function discoverOmpProviderModels(
  input: OmpModelDiscoveryInput,
): Promise<OmpModelDiscoveryResult> {
  const { definition, credential } = input;
  if (credential.status !== 'ready') {
    return {
      status: 'skipped',
      models: [],
      reason: credential.reason ?? 'missing_credentials',
    };
  }
  if (!definition.supportsDynamicModels) {
    return {
      status: 'skipped',
      models: [],
      reason: 'dynamic_discovery_not_supported',
    };
  }
  // info 专用协议没有通用 /models 端点，必须由真实账号上下文驱动的专用发现
  if (
    definition.api !== 'openai-completions' &&
    definition.api !== 'openai-responses'
  ) {
    return {
      status: 'skipped',
      models: [],
      reason: 'provider_specific_discovery_requires_real_account',
    };
  }
  const baseUrl =
    input.baseUrl?.trim() ||
    resolveOmpProviderBaseUrl(definition, input.env ?? process.env);
  if (!baseUrl) {
    return { status: 'skipped', models: [], reason: 'missing_base_url' };
  }
  const secret = credential.secret?.trim();
  if (!secret) {
    return { status: 'skipped', models: [], reason: 'missing_credentials' };
  }

  const now = input.now ?? Date.now();
  const apiProtocol: ApiProtocol =
    definition.api === 'openai-responses'
      ? 'openai-responses'
      : 'openai-completions';
  try {
    const models = await listModels(
      {
        apiProtocol,
        baseUrl,
        apiKey: secret,
        vendorId: definition.id,
        ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
      },
      input.abortSignal,
    );
    return {
      status: 'ok',
      models,
      baseUrl,
      catalog: buildCatalog(models, input.previousCatalog, now),
    };
  } catch (error) {
    return {
      status: 'failed',
      models: [],
      baseUrl,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
