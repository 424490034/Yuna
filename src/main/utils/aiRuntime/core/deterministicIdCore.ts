/**
 * deterministicIdCore — 由种子派生确定性 UUID 形状标识。
 *
 * 相同种子始终映射到同一 id，因而调用方无需持久化「种子→id」映射即可获得
 * 跨请求 / 跨会话轮次稳定的 id（复用消息 blob id、作为提示缓存键等）。
 * 形状为 8-4-4-4-12 十六进制分组，可安全用于任何期待 UUID 字符串的场景。
 */
import { createHash } from 'node:crypto';

/** UUID 形状字符串：8-4-4-4-12 十六进制分组（非严格 RFC 4122 版本/变体位） */
export type DeterministicUuid = `${string}-${string}-${string}-${string}-${string}`;

// info 取 sha256 摘要前 128 位并按 8-4-4-4-12 分组形状化
export function deterministicUuid(seed: string): DeterministicUuid {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

// info 判定字符串是否为确定性 UUID 形状（用于幂等校验，不校验摘要来源）
export function isDeterministicUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
}
