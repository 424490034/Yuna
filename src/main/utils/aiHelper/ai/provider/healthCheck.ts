// info Provider 健康检查服务
// info 通过轻量级 listModels 探测 provider 可用性，并测量响应延迟
// info
// info 身份预设请求头不在本模块内注入：本模块是通用 Provider 层工具（aiHelper），
// info 读取 IDE 身份预设需依赖 aiRuntime/ide/chat 的 Electron 重依赖链，会破坏本模块的
// info @jest-environment node 隔离测试图并造成「通用层依赖具体层」的层次倒置。
// info 调用方（如 IRuntimeServices.checkProviderHealth 的实现）应在构造 ListModelsConfig 时
// info 通过 headers 字段传入身份预设请求头；IDE 自身的模型发现（settings:discoverProviderModels）
// info 与聊天请求链（resolveIdeModelRuntimeConfig）已在调用边界注入。

import { aiLogger } from '../../../logger';
import {
  listModels,
  type ListModelsConfig,
  type ModelListItem,
} from './listModels';

// info 默认健康检查超时时间（10 秒）
const DEFAULT_HEALTH_CHECK_TIMEOUT_MS = 10_000;

// info 健康检查输入配置（扩展 listModels 配置，附加可选 model 字段）
export interface ProviderHealthCheckConfig extends ListModelsConfig {
  // info 用于探测的模型 ID（可选，当前探测策略基于 listModels，不强制需要）
  model?: string;
}

// info 健康检查结果
export interface ProviderHealthCheckResult {
  // info 是否健康
  healthy: boolean;
  // info 探测延迟（毫秒）
  latencyMs?: number;
  // info 失败时的错误信息
  error?: string;
  // info 探测到的模型 ID 列表（成功时填充）
  models?: string[];
}

// info API Key 验证结果
export interface ApiKeyCheckResult {
  // info Key 是否有效
  valid: boolean;
  // info 失败时的错误信息
  error?: string;
  // info 探测到的模型 ID 列表（有效时填充）
  models?: string[];
}

// info 检测错误信息是否为认证错误（401/403）
function isAuthError(message: string): boolean {
  return /401|403|认证失败|unauthorized|forbidden|invalid api key/i.test(
    message,
  );
}

// info 提取模型 ID 列表
function toModelIds(models: ModelListItem[]): string[] {
  return models.map((m) => m.id);
}

// info 执行带超时的探测
async function probeWithTimeout(
  config: ListModelsConfig,
  timeoutMs: number,
  contextLabel: string,
): Promise<ModelListItem[]> {
  const controller = new AbortController();
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      controller.abort(new Error(`${contextLabel}超时`));
      reject(new Error(`${contextLabel}超时（${timeoutMs}ms）`));
    }, timeoutMs);
  });

  try {
    const models = await Promise.race([
      listModels(config, controller.signal),
      timeoutPromise,
    ]);
    return models;
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

// info Provider 健康检查
// info 通过 listModels 探测 provider 可用性，返回健康状态、延迟和模型列表
export async function checkProviderHealth(
  config: ProviderHealthCheckConfig,
  options?: { timeoutMs?: number },
): Promise<ProviderHealthCheckResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_HEALTH_CHECK_TIMEOUT_MS;
  const vendorLabel = config.vendorId || config.apiProtocol;
  const start = performance.now();

  try {
    const models = await probeWithTimeout(
      config,
      timeoutMs,
      '健康检查',
    );

    const latencyMs = performance.now() - start;

    aiLogger.info(
      `[healthCheck] ${vendorLabel} 健康检查成功，延迟 ${Math.round(latencyMs)}ms`,
    );

    return {
      healthy: true,
      latencyMs,
      models: toModelIds(models),
    };
  } catch (error) {
    const latencyMs = performance.now() - start;
    const errorMsg = error instanceof Error ? error.message : String(error);

    aiLogger.warn(
      `[healthCheck] ${vendorLabel} 健康检查失败: ${errorMsg}`,
    );

    return {
      healthy: false,
      latencyMs,
      error: errorMsg,
    };
  }
}

// info 仅验证 API Key 有效性
// info 调用 listModels，返回 401/403 则 Key 无效，返回模型列表则 Key 有效
export async function checkApiKey(
  config: ListModelsConfig,
  options?: { timeoutMs?: number },
): Promise<ApiKeyCheckResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_HEALTH_CHECK_TIMEOUT_MS;
  const vendorLabel = config.vendorId || config.apiProtocol;

  try {
    const models = await probeWithTimeout(
      config,
      timeoutMs,
      'API Key 验证',
    );

    aiLogger.info(
      `[checkApiKey] ${vendorLabel} Key 验证成功，共 ${models.length} 个模型`,
    );

    return {
      valid: true,
      models: toModelIds(models),
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);

    // info 认证错误明确表示 Key 无效
    if (isAuthError(errorMsg)) {
      aiLogger.warn(
        `[checkApiKey] ${vendorLabel} Key 无效或权限不足`,
      );

      return {
        valid: false,
        error: 'API Key 无效或权限不足',
      };
    }

    // info 其他错误（网络、超时、解析等）无法确定 Key 有效性
    aiLogger.warn(
      `[checkApiKey] ${vendorLabel} Key 验证失败（非认证错误）: ${errorMsg}`,
    );

    return {
      valid: false,
      error: errorMsg,
    };
  }
}
