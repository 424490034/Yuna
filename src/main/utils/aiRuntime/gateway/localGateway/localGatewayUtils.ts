// info 本地模型网关通用工具：常量时间密钥比较、token 估算与展示地址归一化

import crypto from 'crypto';

import { LOCAL_MODEL_GATEWAY_LOOPBACK_HOST } from '../../../../../shared/ide/localModelGateway';

// info 归一化展示地址列表（去空、去重）
export function normalizeGatewayHosts(
  value: string[] | undefined,
): string[] | undefined {
  if (!value) return undefined;
  // info 有序集合保持用户勾选顺序
  const hosts = new Set<string>();
  for (const item of value) {
    if (item.trim()) hosts.add(item.trim());
  }
  return [...hosts];
}

// info 计算新建网关的初始展示地址（入参为空时回退全量网卡）
export function resolveInitialVisibleHosts(
  inputHosts: string[] | undefined,
  lanHosts: string[],
): string[] {
  const normalized = normalizeGatewayHosts(inputHosts);
  if (normalized && normalized.length > 0) return normalized;
  return [
    LOCAL_MODEL_GATEWAY_LOOPBACK_HOST,
    ...lanHosts.filter((host) => host !== LOCAL_MODEL_GATEWAY_LOOPBACK_HOST),
  ];
}

// info 等长字符串常量时间比较
export function isSameSecret(actual: string, expected: string): boolean {
  // info 长度不同直接拒绝，避免 timingSafeEqual 抛错
  const actualBuf = Buffer.from(actual, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

// info Gemini 请求体 token 粗略估算（不进入上游生成链路）
export function estimateGeminiTokenCount(body: unknown): number {
  // info 直接按 JSON 体积估算，仅用于客户端 token 计数请求
  try {
    return Math.ceil(JSON.stringify(body ?? {}).length / 4);
  } catch {
    return 0;
  }
}
