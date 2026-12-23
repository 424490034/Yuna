// info 本地模型网关请求辅助：错误文本与响应信封校验

import type { LocalModelGatewayEnvelope } from './localGatewayApi';

// info 错误文本提取
export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// info 校验响应信封
export function unwrapEnvelope<T>(
  envelope: LocalModelGatewayEnvelope<T> | undefined,
): T {
  if (!envelope?.success || envelope.data === undefined) {
    throw new Error(envelope?.error || 'Local gateway request failed');
  }
  return envelope.data;
}
