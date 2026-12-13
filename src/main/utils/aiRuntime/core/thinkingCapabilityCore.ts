/**
 * thinkingCapabilityCore — 思考能力双向学习结构（enable / disable）与缓存合并纯核心。
 *
 * 每个方向各自探测、各自过期：缺一半表示「未知」而非「不支持」。旧版本只存开启方向的
 * 单形记录，读取时回填为 { enable }。partial 证据只短期缓存，绝不覆盖完整的另一半。
 */

// info 思考探测方言（开放字符串，unknown 方言原样保留）
export type ThinkingProbeFormat = string;

// info 单次开启方向探测记录
export interface ThinkingProbeAttempt {
  // info 方言
  format: ThinkingProbeFormat;
  // info 档位（toggle 方言缺省）
  effort?: string;
  // info 是否被接受
  accepted: boolean;
  // info 是否观测到推理
  observed: boolean;
}

// info 学习到的开启方向开关与证据
export interface ThinkingEnableCapability {
  // info 学习时间戳（epoch ms）
  checkedAt: number;
  // info 命中的方言
  format: ThinkingProbeFormat;
  // info 可用档位
  efforts: readonly string[];
  // info 是否观测到推理
  observed: boolean;
  // info 探测记录
  attempts: readonly ThinkingProbeAttempt[];
  // info 有探测未完成时仅短期缓存
  partial?: boolean;
}

// info 关思考编码词表（none 表示未学到可用开关）
export type ThinkingDisableMode =
  | 'omit'
  | 'lowest-effort'
  | 'none-effort'
  | 'openrouter-enabled-false'
  | 'cline-enabled-false'
  | 'venice-disable-thinking'
  | 'zai-thinking-disabled'
  | 'qwen-enable-thinking-false'
  | 'qwen-template-false'
  | 'chat-template-thinking-false'
  | 'none';

// info 非 none 的关思考编码
export type ThinkingDisableEncoding = Exclude<ThinkingDisableMode, 'none'>;

// info 单次关思考探测记录
export interface ThinkingDisableAttempt {
  // info 关思考编码
  mode: ThinkingDisableEncoding;
  // info 是否被接受
  accepted: boolean;
  // info 是否仍观测到推理
  observed: boolean;
}

// info 学习到的关思考开关与证据
export interface ThinkingDisableCapability {
  // info 学习时间戳（epoch ms）
  checkedAt: number;
  // info 胜出编码；none 表示没有编码真正关掉推理
  mode: ThinkingDisableMode;
  // info 探测记录
  attempts: readonly ThinkingDisableAttempt[];
  // info 有偏好编码未完成时仅短期缓存
  partial?: boolean;
}

// info 双向思考能力（缺一半表示未知，不等于不支持）
export interface ThinkingCapability {
  // info 开启方向
  enable?: ThinkingEnableCapability;
  // info 关闭方向
  disable?: ThinkingDisableCapability;
}

// info 完整证据的有效期（稳定结果）
const STABLE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
// info partial 证据重试窗口
const PARTIAL_RETRY_MS = 30 * 60 * 1000;
// info 落到 none 的结果一天后复核
const NONE_RECHECK_MS = 24 * 60 * 60 * 1000;

// info 合法关思考编码集合
const DISABLE_ENCODINGS: ReadonlySet<ThinkingDisableEncoding> = new Set([
  'omit',
  'lowest-effort',
  'none-effort',
  'openrouter-enabled-false',
  'cline-enabled-false',
  'venice-disable-thinking',
  'zai-thinking-disabled',
  'qwen-enable-thinking-false',
  'qwen-template-false',
  'chat-template-thinking-false',
]);

// info 收窄为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 校验时间戳与 partial 字段
function isTimestamped(value: Record<string, unknown>): boolean {
  const checkedAt = value.checkedAt;
  if (typeof checkedAt !== 'number' || !Number.isSafeInteger(checkedAt) || checkedAt < 0) {
    return false;
  }
  return value.partial === undefined || typeof value.partial === 'boolean';
}

// info 校验 accepted/observed 证据对（observed 必须基于 accepted）
function isEvidence(value: Record<string, unknown>): boolean {
  return (
    typeof value.accepted === 'boolean' &&
    typeof value.observed === 'boolean' &&
    (!value.observed || value.accepted)
  );
}

// info 校验关思考编码
function isDisableEncoding(value: unknown): value is ThinkingDisableEncoding {
  return typeof value === 'string' && DISABLE_ENCODINGS.has(value as ThinkingDisableEncoding);
}

// info 校验单次开启方向探测记录
export function isThinkingProbeAttempt(value: unknown): value is ThinkingProbeAttempt {
  if (!isRecord(value) || !isEvidence(value) || typeof value.format !== 'string') {
    return false;
  }
  return value.effort === undefined || typeof value.effort === 'string';
}

// info 校验开启方向能力
export function isThinkingEnableCapability(value: unknown): value is ThinkingEnableCapability {
  if (!isRecord(value) || !isTimestamped(value)) return false;
  if (typeof value.format !== 'string' || typeof value.observed !== 'boolean') return false;
  if (!Array.isArray(value.efforts)) return false;
  const efforts: unknown[] = value.efforts;
  if (!efforts.every((item) => typeof item === 'string')) return false;
  if (!Array.isArray(value.attempts) || !value.attempts.every(isThinkingProbeAttempt)) {
    return false;
  }
  // info format 为 none 时档位必须为空，其余非空
  return value.format === 'none' ? efforts.length === 0 : efforts.length > 0;
}

// info 校验单次关思考探测记录
export function isThinkingDisableAttempt(value: unknown): value is ThinkingDisableAttempt {
  return isRecord(value) && isDisableEncoding(value.mode) && isEvidence(value);
}

// info 校验关闭方向能力
export function isThinkingDisableCapability(
  value: unknown,
): value is ThinkingDisableCapability {
  if (!isRecord(value) || !isTimestamped(value)) return false;
  if (value.mode !== 'none' && !isDisableEncoding(value.mode)) return false;
  return Array.isArray(value.attempts) && value.attempts.every(isThinkingDisableAttempt);
}

// info 校验双向能力（至少一半存在）
function isThinkingCapability(value: unknown): value is ThinkingCapability {
  if (!isRecord(value)) return false;
  const enable = value.enable;
  const disable = value.disable;
  if (enable === undefined && disable === undefined) return false;
  return (
    (enable === undefined || isThinkingEnableCapability(enable)) &&
    (disable === undefined || isThinkingDisableCapability(disable))
  );
}

// info 归一缓存值：旧单形（仅开启方向字段）回填为 { enable }；双向形状直接校验
export function normalizeThinkingCapability(
  value: unknown,
): ThinkingCapability | undefined {
  if (isThinkingEnableCapability(value)) {
    return { enable: value };
  }
  return isThinkingCapability(value) ? value : undefined;
}

// info 某方向缓存是否仍在有效期：partial 短窗重试、none 一天后复核、其余长稳
export function isThinkingHalfFresh(
  half: { checkedAt: number; partial?: boolean },
  settledOnNone: boolean,
  now: number = Date.now(),
): boolean {
  const age = now - half.checkedAt;
  const maxAge = half.partial
    ? PARTIAL_RETRY_MS
    : settledOnNone
      ? NONE_RECHECK_MS
      : STABLE_MAX_AGE_MS;
  return age >= 0 && age < maxAge;
}

// info 仅保留仍有效的方向（两半都失效返回 undefined）
export function freshThinkingCapability(
  capability: ThinkingCapability,
  now: number = Date.now(),
): ThinkingCapability | undefined {
  const enable =
    capability.enable &&
    isThinkingHalfFresh(capability.enable, capability.enable.format === 'none', now)
      ? capability.enable
      : undefined;
  const disable =
    capability.disable &&
    isThinkingHalfFresh(capability.disable, capability.disable.mode === 'none', now)
      ? capability.disable
      : undefined;
  if (enable === undefined && disable === undefined) return undefined;
  return { ...(enable ? { enable } : {}), ...(disable ? { disable } : {}) };
}

// info partial 证据不得覆盖更新的完整证据
export function mergeThinkingHalf<T extends { partial?: boolean }>(
  stored: T | undefined,
  incoming: T | undefined,
): T | undefined {
  if (incoming === undefined) return stored;
  if (incoming.partial && stored !== undefined && !stored.partial) return stored;
  return incoming;
}

// info 按方向合并双向能力（省略的方向保留既有值）
export function mergeThinkingCapability(
  stored: ThinkingCapability | undefined,
  incoming: ThinkingCapability,
): ThinkingCapability {
  const enable = mergeThinkingHalf(stored?.enable, incoming.enable);
  const disable = mergeThinkingHalf(stored?.disable, incoming.disable);
  return { ...(enable ? { enable } : {}), ...(disable ? { disable } : {}) };
}
