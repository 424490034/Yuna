// info OMP 新增 Provider 账户/目录 RPC：账户列表、凭据状态、登录入口、模型发现
// info 无真实凭据时统一返回 skipped，不伪造成功

import { discoverOmpProviderModels } from '../../../aiHelper/ai/provider/omp/discovery';
import { evaluateOmpProviderCredential } from '../../../aiHelper/ai/provider/omp/credentialGate';
import { getOmpProviderDefinition } from '../../../aiHelper/ai/provider/omp/registry';
import type { OmpEnv } from '../../../aiHelper/ai/provider/omp/registry';
import {
  buildOmpProviderViews,
  describeOmpReason,
} from '../../../aiHelper/ai/provider/omp/uiView';
import type { OmpProviderView } from '../../../aiHelper/ai/provider/omp/uiView';
import type { OmpProviderDefinition } from '../../../aiHelper/ai/provider/omp/types';
import type { OmpDiscoveryFetch } from '../../../aiHelper/ai/provider/omp/discovery';
import type { DiscoveredReasoningLadder } from '../../../aiHelper/ai/provider/reasoningLadderCore';
import type { LogicFuncProps } from '../../router';

// info 支持的 RPC 动作
export type OmpProviderAction = 'list' | 'discover' | 'login';

// info 依赖注入（测试可替换环境变量与 fetch）
export interface OmpProviderDeps {
  // info 环境变量快照
  env?: OmpEnv;
  // info 当前时间
  now?: number;
  // info 模型发现 fetch
  fetchImpl?: OmpDiscoveryFetch;
}

// info Provider 列表响应
export interface OmpProviderListResult {
  // info 是否成功
  success: boolean;
  // info 账户/目录视图
  providers?: OmpProviderView[];
  // info 错误信息
  error?: string;
}

// info 模型发现响应
export interface OmpProviderDiscoverResult {
  // info 是否成功
  success: boolean;
  // info 结论
  status: 'ok' | 'skipped' | 'failed';
  // info 发现的模型（携带 reasoning 梯度，缺失时不产生该键）
  models?: Array<{ id: string; name: string; reasoningLadder?: DiscoveredReasoningLadder }>;
  // info 实际端点
  baseUrl?: string;
  // info 跳过原因
  reason?: string;
  // info 面向用户的中文说明
  message?: string;
  // info 失败信息
  error?: string;
}

// info 登录入口响应
export interface OmpProviderLoginResult {
  // info 是否成功
  success: boolean;
  // info 凭据已存在，无需登录
  alreadyConfigured?: boolean;
  // info 直接跳过（无真实 OAuth 凭据）
  skipped?: boolean;
  // info 原因码
  reason?: string;
  // info 面向用户的中文说明
  message?: string;
  // info 错误信息
  error?: string;
}

// info 单个 Provider 动作结果联合
export type OmpProviderActionResult =
  | OmpProviderListResult
  | OmpProviderDiscoverResult
  | OmpProviderLoginResult;

// info 读取字符串字段（去空白，空值视为未设置）
function readString(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed ? trimmed : undefined;
}

// info 解析 Provider 定义（未知返回 undefined）
function resolveDefinition(
  providerId: string | undefined,
): OmpProviderDefinition | undefined {
  return providerId ? getOmpProviderDefinition(providerId) : undefined;
}

// info 构建模型发现响应（含结论与中文说明）
function buildDiscoverResult(
  status: 'ok' | 'skipped' | 'failed',
  payload: {
    models?: Array<{ id: string; name: string; reasoningLadder?: DiscoveredReasoningLadder }>;
    baseUrl?: string;
    reason?: string;
    error?: string;
  },
): OmpProviderDiscoverResult {
  return {
    success: status === 'ok',
    status,
    ...(payload.models ? { models: payload.models } : {}),
    ...(payload.baseUrl ? { baseUrl: payload.baseUrl } : {}),
    ...(payload.reason ? { reason: payload.reason } : {}),
    ...(payload.reason ? { message: describeOmpReason(payload.reason) } : {}),
    ...(payload.error ? { error: payload.error } : {}),
  };
}

// info 处理模型发现动作
async function handleDiscover(
  body: Record<string, unknown>,
  deps: OmpProviderDeps,
): Promise<OmpProviderDiscoverResult> {
  const definition = resolveDefinition(readString(body.providerId));
  if (!definition) {
    return buildDiscoverResult('failed', { reason: 'unknown_provider' });
  }
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now();
  const apiKey = readString(body.apiKey);
  const credential = evaluateOmpProviderCredential({
    definition,
    ...(apiKey ? { source: { apiKey } } : {}),
    env,
    now,
  });
  const baseUrl = readString(body.baseUrl);
  try {
    const result = await discoverOmpProviderModels({
      definition,
      credential,
      ...(baseUrl ? { baseUrl } : {}),
      env,
      now,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    });
    return buildDiscoverResult(result.status, {
      models: result.models.map((model) => ({
        id: model.id,
        name: model.name ?? model.id,
        ...(model.reasoningLadder !== undefined
          ? { reasoningLadder: model.reasoningLadder }
          : {}),
      })),
      ...(result.baseUrl ? { baseUrl: result.baseUrl } : {}),
      ...(result.reason ? { reason: result.reason } : {}),
      ...(result.error ? { error: result.error } : {}),
    });
  } catch (error) {
    return buildDiscoverResult('failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

// info 处理登录入口动作（无真实 OAuth 应用凭据时明确 skipped）
function handleLogin(
  body: Record<string, unknown>,
  deps: OmpProviderDeps,
): OmpProviderLoginResult {
  const definition = resolveDefinition(readString(body.providerId));
  if (!definition) {
    return {
      success: false,
      reason: 'unknown_provider',
      message: describeOmpReason('unknown_provider'),
    };
  }
  const credential = evaluateOmpProviderCredential({
    definition,
    env: deps.env ?? process.env,
    now: deps.now ?? Date.now(),
  });
  if (credential.status === 'ready') {
    return { success: true, alreadyConfigured: true, message: '凭据已就绪' };
  }
  const hasOAuth = definition.authModes.some((mode) => mode.startsWith('oauth'));
  if (!hasOAuth) {
    return {
      success: false,
      reason: 'api_key_required',
      message: describeOmpReason('api_key_required'),
    };
  }
  return {
    success: true,
    skipped: true,
    reason: 'oauth_not_configured',
    message: describeOmpReason('oauth_not_configured'),
  };
}

// info 处理单个 RPC 动作（可分派测试）
export async function handleOmpProviderRequest(
  body: Record<string, unknown>,
  deps: OmpProviderDeps = {},
): Promise<OmpProviderActionResult> {
  const action = readString(body.action) as OmpProviderAction | undefined;
  if (action === 'discover') {
    return handleDiscover(body, deps);
  }
  if (action === 'login') {
    return handleLogin(body, deps);
  }
  if (action === 'list') {
    return {
      success: true,
      providers: buildOmpProviderViews({
        env: deps.env ?? process.env,
        now: deps.now ?? Date.now(),
      }),
    };
  }
  return { success: false, error: '不支持的 action' };
}

// info nodeServer RPC 入口
export default async function ompProviderHandler({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>): Promise<OmpProviderActionResult> {
  const body = (requestBody.body ?? {}) as Record<string, unknown>;
  return handleOmpProviderRequest(body);
}
