/**
 * responsesWebSocketSettingsCore — Responses WebSocket 传输设置解析
 *
 * 设置域：agent.responsesWebSocket（缺省关闭；关闭时保持 HTTP+SSE 既有链路）。
 * 解析对非法值宽容回退保守缺省，永不抛错。
 */

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../ide/chat/ideYunaSettingsStore';
import type { ResponsesWebSocketPoolOptions } from './responsesWebSocketPoolCore';
import { createNodeResponsesSocketFactory } from './responsesWebSocketTransportCore';

/** 建连超时（毫秒） */
export const RESPONSES_WS_CONNECT_TIMEOUT_MS = 10_000;

/** 失败冷却时长（毫秒） */
export const RESPONSES_WS_COOLDOWN_MS = 60_000;

/** 运行时开关解析结果 */
export interface ResponsesWebSocketRuntimeConfig {
  /** 是否启用 WebSocket 传输 */
  enabled: boolean;
  /** 帧间空闲超时（同时作为首帧超时与连接空闲复用窗口） */
  idleTimeoutMs: number;
  /** 建连/读帧失败时是否回退 HTTP+SSE */
  fallbackEnabled: boolean;
  /** 连续失败达此次数后该会话固定 HTTP+SSE */
  maxReconnect: number;
}

/** 运行时传输开关覆盖（worker 线程使用主线程解析结果） */
export interface ResponsesWebSocketConfigOverrides {
  /** 是否启用 WebSocket 传输 */
  enabled: boolean;
  /** 帧间空闲超时 */
  idleTimeoutMs: number;
  /** 失败时是否回退 HTTP+SSE */
  fallbackEnabled: boolean;
  /** 连续失败上限 */
  maxReconnect: number;
}

/** 解析入参（注入设置快照或运行时覆盖，测试可覆盖） */
export interface ResolveResponsesWebSocketConfigInput {
  /** 设置快照（缺省读进程内 IDE 设置存储） */
  settingsRoot?: Record<string, unknown>;
  /** 运行时覆盖（优先于设置快照；worker 内不读设置存储） */
  overrides?: ResponsesWebSocketConfigOverrides;
}

/** 缺省运行时配置（保守：关闭、短超时、允许回退、失败两次熔断） */
const DEFAULT_CONFIG: ResponsesWebSocketRuntimeConfig = {
  enabled: false,
  idleTimeoutMs: 30_000,
  fallbackEnabled: true,
  maxReconnect: 2,
};

/** 归一空闲超时（非法值回退缺省，范围 5 秒至 5 分钟） */
function normalizeIdleTimeout(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(300_000, Math.max(5_000, Math.floor(value)))
    : DEFAULT_CONFIG.idleTimeoutMs;
}

/** 归一连续失败上限（非法值回退缺省，范围 0 至 5） */
function normalizeMaxReconnect(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(5, Math.max(0, Math.floor(value)))
    : DEFAULT_CONFIG.maxReconnect;
}

/** 读取 IDE 设置快照（缺失或异常返回空对象） */
function readSettingsRoot(): Record<string, unknown> {
  try {
    const stored = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return {};
    }
    return stored;
  } catch {
    return {};
  }
}

/** 解析 agent.responsesWebSocket 设置域（非法值回退缺省） */
export function resolveResponsesWebSocketConfig(
  input?: ResolveResponsesWebSocketConfigInput,
): ResponsesWebSocketRuntimeConfig {
  // info 运行时覆盖优先：worker 线程不读设置存储，直接消费主线程解析结果
  const overrides = input?.overrides;
  if (overrides) {
    return {
      enabled: overrides.enabled === true,
      idleTimeoutMs: normalizeIdleTimeout(overrides.idleTimeoutMs),
      fallbackEnabled: overrides.fallbackEnabled !== false,
      maxReconnect: normalizeMaxReconnect(overrides.maxReconnect),
    };
  }
  const root = input?.settingsRoot ?? readSettingsRoot();
  const agent = root.agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
    return { ...DEFAULT_CONFIG };
  }
  const raw = (agent as Record<string, unknown>).responsesWebSocket;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_CONFIG };
  }
  const domain = raw as { enabled?: unknown; idleTimeoutMs?: unknown; fallbackEnabled?: unknown; maxReconnect?: unknown };
  return {
    enabled: domain.enabled === true,
    idleTimeoutMs: normalizeIdleTimeout(domain.idleTimeoutMs),
    fallbackEnabled: domain.fallbackEnabled !== false,
    maxReconnect: normalizeMaxReconnect(domain.maxReconnect),
  };
}

/**
 * 构造连接池参数（供全局池首次创建）。
 * @param config 运行时配置
 * @param overrides 测试覆盖项
 */
export function buildResponsesWebSocketPoolOptions(
  config: ResponsesWebSocketRuntimeConfig,
  overrides?: Partial<ResponsesWebSocketPoolOptions>,
): ResponsesWebSocketPoolOptions {
  return {
    createSocket: createNodeResponsesSocketFactory(),
    connectTimeoutMs: RESPONSES_WS_CONNECT_TIMEOUT_MS,
    firstEventTimeoutMs: config.idleTimeoutMs,
    idleTimeoutMs: config.idleTimeoutMs,
    idleReuseMs: config.idleTimeoutMs,
    cooldownMs: RESPONSES_WS_COOLDOWN_MS,
    maxReconnect: config.maxReconnect,
    ...overrides,
  };
}
