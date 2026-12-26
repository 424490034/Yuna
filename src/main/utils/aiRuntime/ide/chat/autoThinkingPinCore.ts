/**
 * autoThinkingPinCore — auto-thinking 线程级固定档位策略（会话级选择语义）
 *
 * 背景：provider 的 reasoning_effort 属于会影响提示前缀缓存复用的请求头参数，
 * 同一线程内每轮按消息难度重新分类并改档会导致整段前缀缓存失效。
 * 按 DSH 的会话级模型选择语义：auto 档在线程首次使用时解析一次为显式档位并固定，
 * 后续轮次同路由复用固定档位；仅模型路由变化、用户切到非 auto 档位或新建线程时重新解析。
 */
import type { AutoThinkingDifficulty } from './autoThinkingCore';

/** 线程固定 auto-thinking 档位记录 */
export interface AutoThinkingPin {
  /** 固定的低/中/高档位（显式映射到 reasoning effort） */
  level: AutoThinkingDifficulty;
  /** 固定时对应的模型路由键（provider/model/protocol） */
  routeKey: string;
}

/** 构建固定档位的模型路由键（provider + model + protocol，不携带密钥或端点凭据） */
export function buildAutoThinkingRouteKey(route: {
  providerKey?: string;
  modelId: string;
  apiProtocol?: string;
}): string {
  return `${route.providerKey ?? 'default'}\u001f${route.modelId}\u001f${route.apiProtocol ?? ''}`;
}

/** 校验并归一持久化的固定档位记录（损坏/非法值返回 undefined，触发重新解析） */
export function normalizeAutoThinkingPin(value: unknown): AutoThinkingPin | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const level = record.level;
  const routeKey = record.routeKey;
  if (level !== 'low' && level !== 'medium' && level !== 'high') {
    return undefined;
  }
  if (typeof routeKey !== 'string' || routeKey.length === 0) {
    return undefined;
  }
  return { level, routeKey };
}

/**
 * 判断本轮是否应直接复用线程固定档位（命中则跳过难度分类器）
 *
 * @param input 固定记录、当前路由、配置档位、用户文本与 chillax 命中态
 * @returns 可复用的固定档位；不适用或需要重新分类时 undefined
 */
export function shouldReuseAutoThinkingPin(input: {
  pin: AutoThinkingPin | undefined;
  routeKey: string;
  configuredLevel: string;
  lastUserText: string;
  chillaxApplied: boolean;
}): AutoThinkingDifficulty | undefined {
  // info 仅 auto 配置且无 chillax 显式降档、有实际用户文本时适用
  if (
    input.configuredLevel !== 'auto'
    || input.chillaxApplied
    || !input.lastUserText.trim()
  ) {
    return undefined;
  }
  if (!input.pin || input.pin.routeKey !== input.routeKey) {
    return undefined;
  }
  return input.pin.level;
}
