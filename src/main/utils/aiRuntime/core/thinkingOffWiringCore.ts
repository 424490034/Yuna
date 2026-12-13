/**
 * thinkingOffWiringCore — 关思考探测与双向能力的接线层。
 *
 * 把「关思考探测」结论与「双向能力缓存」接入请求装配决策：
 * - dialect 未验证且关思考时用门控决定是否探测，否则只消费已学习缓存；
 * - forceReasoningOff 绝不探测，仅消费缓存；
 * - 学习结果按 { enable, disable } 双向结构合并持久，旧单形自动回填。
 * 未命中门控或没有探测执行器时原样返回缓存，线上行为不变。
 */

import type { ModelCapabilities } from './types';
import {
  freshThinkingCapability,
  mergeThinkingCapability,
  normalizeThinkingCapability,
  type ThinkingCapability,
  type ThinkingDisableCapability,
  type ThinkingDisableEncoding,
} from './thinkingCapabilityCore';
import {
  resolveOmpThinkingOff,
  shouldProbeOmpThinkingOff,
  type OmpThinkingOffCapability,
  type OmpThinkingOffEncoding,
  type OmpThinkingOffGateInput,
  type OmpThinkingOffRunner,
} from '../../aiHelper/ai/provider/omp/thinkingOffProbe';
import type { ReasoningDisableMode } from '../compat/requestCompatPolicyCore';

// info 探测胜出编码 → 线上关闭模式（resolved/none 不产生可消费模式）
const ENCODING_TO_DISABLE_MODE: Readonly<
  Partial<Record<OmpThinkingOffEncoding, ThinkingDisableEncoding>>
> = {
  'none-effort': 'none-effort',
  'chat-template-thinking-false': 'chat-template-thinking-false',
  'qwen-enable-thinking-false': 'qwen-enable-thinking-false',
  'openrouter-enabled-false': 'openrouter-enabled-false',
};

// info 可被请求装配消费的关闭模式集合（与 compat 关闭模式一一对应）
const CONSUMABLE_DISABLE_MODES: ReadonlySet<string> = new Set<ReasoningDisableMode>([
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

// info 进程内双向能力缓存（按 provider/api/endpoint/model 分键，跨请求复用学习结果）
const capabilityCache = new Map<string, ThinkingCapability>();

// info 读取已缓存的双向能力（缺失返回 undefined）
export function readThinkingOffCache(key: string): ThinkingCapability | undefined {
  return capabilityCache.get(key);
}

// info 写入双向能力：按方向合并，partial 证据不覆盖完整半区
export function writeThinkingOffCache(
  key: string,
  incoming: ThinkingCapability,
): ThinkingCapability {
  const merged = mergeThinkingCapability(capabilityCache.get(key), incoming);
  capabilityCache.set(key, merged);
  return merged;
}

// info 清空进程内缓存（测试与切端点时使用）
export function resetThinkingOffCacheForTesting(): void {
  capabilityCache.clear();
}

// info 把探测胜出编码转成双向能力的关闭半区（未映射编码记为 none）
export function toThinkingDisableCapability(
  off: OmpThinkingOffCapability,
): ThinkingDisableCapability {
  const mode =
    off.encoding === 'none' ? 'none' : (ENCODING_TO_DISABLE_MODE[off.encoding] ?? 'none');
  const attempts = off.attempts.flatMap((attempt) => {
    const mapped = ENCODING_TO_DISABLE_MODE[attempt.encoding];
    return mapped === undefined
      ? []
      : [{ mode: mapped, accepted: attempt.accepted, observed: attempt.observed }];
  });
  return {
    checkedAt: off.checkedAt,
    mode,
    attempts,
    ...(off.partial ? { partial: true } : {}),
  };
}

// info 取能力对象中可被请求装配消费的关闭模式（none/缺失返回 undefined）
function consumableDisableMode(
  capability: ThinkingCapability | undefined,
): ReasoningDisableMode | undefined {
  const mode = capability?.disable?.mode;
  if (mode === undefined || mode === 'none') {
    return undefined;
  }
  return CONSUMABLE_DISABLE_MODES.has(mode) ? (mode as ReasoningDisableMode) : undefined;
}

// info 消费已学习关闭模式：归一 + 保鲜后返回可装配的关闭模式
export function resolveLearnedThinkingDisableMode(
  capability: unknown,
  now: number = Date.now(),
): ReasoningDisableMode | undefined {
  const normalized = normalizeThinkingCapability(capability);
  if (!normalized) {
    return undefined;
  }
  return consumableDisableMode(freshThinkingCapability(normalized, now));
}

// info 学习/消费决策入参
export interface ThinkingOffLearnInput {
  // info 关思考门控
  gate: OmpThinkingOffGateInput;
  // info 已持久化双向能力（未知原样）
  cached?: unknown;
  // info 探测执行器（缺失时仅消费缓存）
  runAttempt?: OmpThinkingOffRunner;
  // info 时钟
  now?: number;
}

// info 学习/消费决策结论
export interface ThinkingOffLearnResult {
  // info 合并后的双向能力（含关闭半区）
  capability?: ThinkingCapability;
  // info 本次生效的关闭模式
  disableMode?: ReasoningDisableMode;
  // info 是否实际发起探测
  probed: boolean;
}

// info 归一 + 保鲜后的缓存能力
function freshCached(cached: unknown, now: number): ThinkingCapability | undefined {
  const normalized = normalizeThinkingCapability(cached);
  return normalized ? freshThinkingCapability(normalized, now) : undefined;
}

// info 关思考探测/缓存决策：force 只读缓存，命中缓存不探测，未命中门控不探测，否则探测并按方向合并
export async function resolveThinkingOffLearn(
  input: ThinkingOffLearnInput,
): Promise<ThinkingOffLearnResult> {
  const now = input.now ?? Date.now();
  const fresh = freshCached(input.cached, now);
  // info forceReasoningOff：绝不探测，仅消费缓存的关闭半区
  if (input.gate.forceReasoningOff === true) {
    return { capability: fresh, disableMode: consumableDisableMode(fresh), probed: false };
  }
  // info 已有新鲜关闭半区：直接用缓存，不再探测
  if (fresh?.disable) {
    return { capability: fresh, disableMode: consumableDisableMode(fresh), probed: false };
  }
  // info 门控未命中或无执行器：不探测，保留缓存
  if (!shouldProbeOmpThinkingOff(input.gate) || !input.runAttempt) {
    return { capability: fresh, disableMode: consumableDisableMode(fresh), probed: false };
  }
  // info 门控命中：并发探测关思考编码，首个被接受且无推理观测的编码胜出
  const off = await resolveOmpThinkingOff({ ...input.gate, runAttempt: input.runAttempt });
  if (!off) {
    return { capability: fresh, disableMode: consumableDisableMode(fresh), probed: true };
  }
  const merged = mergeThinkingCapability(fresh, {
    disable: toThinkingDisableCapability(off),
  });
  return { capability: merged, disableMode: consumableDisableMode(merged), probed: true };
}

// info 门控 + 缓存写回：把学习结果按双向结构落入进程缓存并返回生效模式
export interface PrepareThinkingOffInput {
  // info 缓存键（provider/api/endpoint/model）
  cacheKey: string;
  // info 关思考门控
  gate: OmpThinkingOffGateInput;
  // info 探测执行器（缺失时仅消费缓存）
  runAttempt?: OmpThinkingOffRunner;
  // info 时钟
  now?: number;
}

// info 门控 + 缓存写回结论
export interface PrepareThinkingOffResult {
  // info 生效的双向能力
  capability?: ThinkingCapability;
  // info 生效的关闭模式
  disableMode?: ReasoningDisableMode;
  // info 是否实际探测
  probed: boolean;
}

// info 读取缓存 → 决策 → 探测结果按方向写回缓存
export async function prepareThinkingOffCapability(
  input: PrepareThinkingOffInput,
): Promise<PrepareThinkingOffResult> {
  const cached = readThinkingOffCache(input.cacheKey);
  const result = await resolveThinkingOffLearn({
    gate: input.gate,
    cached,
    runAttempt: input.runAttempt,
    now: input.now,
  });
  // info 实际探测后才写回，纯缓存消费不产生无谓写入
  if (result.probed && result.capability) {
    writeThinkingOffCache(input.cacheKey, result.capability);
  }
  return result;
}

// info 把学习到的关闭模式覆盖到能力位（未命中时原样返回，关闭/未命中零变化）
export function withLearnedThinkingDisableMode(
  capabilities: ModelCapabilities | undefined,
  disableMode: ReasoningDisableMode | undefined,
): ModelCapabilities | undefined {
  if (!capabilities || disableMode === undefined) {
    return capabilities;
  }
  return { ...capabilities, reasoningDisableMode: disableMode } as ModelCapabilities;
}
