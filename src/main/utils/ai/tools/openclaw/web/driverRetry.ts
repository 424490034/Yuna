/**
 * Provider 驱动多 Key 轮转重试
 * 仅在鉴权类失败时切换到备用 Key，其余错误直接上抛
 */
import type { WebSearchProviderDriver } from '../../_shared/webSearchTypes';
import { classifyAuthFailure } from '../../../../aiRuntime/core/authRetryPolicyCore';
import { aiLogger } from '../../../../logger';

// 支持多 Key 轮转的驱动能力
type KeyRotatableDriver = {
  // 可用 Key 数量
  getApiKeyCount?: () => number;
};

// 从 provider 错误中提取 HTTP 状态码
function extractHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const record = error as {
    status?: unknown;
    statusCode?: unknown;
    response?: { status?: unknown };
  };
  const candidates = [record.status, record.statusCode, record.response?.status];
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

// 鉴权失败时按配置的多 Key 轮转重试
export async function runWithApiKeyRetry<T>(
  driver: WebSearchProviderDriver,
  run: () => Promise<T>,
): Promise<T> {
  const keyCount = (driver as KeyRotatableDriver).getApiKeyCount?.() ?? 1;
  if (keyCount <= 1) {
    return run();
  }
  let attempt = 0;
  for (;;) {
    try {
      return await run();
    } catch (error) {
      const status = extractHttpStatus(error);
      if (classifyAuthFailure(status) === 'none' || attempt >= keyCount - 1) {
        throw error;
      }
      attempt += 1;
      aiLogger.warn(
        `[webSearch:${driver.providerId}] 鉴权失败(${status})，切换备用 Key 重试 ${attempt}/${keyCount - 1}`,
      );
    }
  }
}
