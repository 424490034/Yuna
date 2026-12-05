/**
 * 工作区钩子配置内核：解析、归一化与指纹计算。
 *
 * 口径：
 * - 配置固定位于工作区 `.yuna/hooks.json`，形状为 `{ version, hooks: [] }`，
 *   可选 `failurePolicy` 与 `circuitBreaker`；
 * - 单条非法配置只跳过自身并记录原因，不影响其余钩子；
 * - 指纹按归一化条目内容计算，配置任意字段变化即视为需重新审批。
 */

import { createHash } from 'node:crypto';
import {
  DEFAULT_HOOK_BREAKER_FAILURE_THRESHOLD,
  DEFAULT_HOOK_BREAKER_RECOVERY_MS,
} from '../../core/hookFailureGateCore';
import {
  DEFAULT_HOOK_FAILURE_POLICY,
  type HookFailurePolicy,
  type HookKind,
} from '../../core/hookContractCore';

export {
  DEFAULT_HOOK_BREAKER_FAILURE_THRESHOLD as HOOK_BREAKER_FAILURE_THRESHOLD,
  DEFAULT_HOOK_BREAKER_RECOVERY_MS as HOOK_BREAKER_RECOVERY_MS,
} from '../../core/hookFailureGateCore';

/** 钩子名最大长度 */
export const HOOK_NAME_MAX_LENGTH = 64;
/** 匹配器最大长度 */
export const HOOK_MATCHER_MAX_LENGTH = 128;
/** 命令最大长度 */
export const HOOK_COMMAND_MAX_LENGTH = 4096;
/** 超时下限（毫秒） */
export const HOOK_TIMEOUT_MIN_MS = 500;
/** 超时上限（毫秒） */
export const HOOK_TIMEOUT_MAX_MS = 30_000;
/** 超时缺省值（毫秒） */
export const HOOK_TIMEOUT_DEFAULT_MS = 5_000;
/** 通配匹配器 */
export const HOOK_MATCHER_ALL = '*';
/** 熔断阈值下限 */
export const HOOK_BREAKER_FAILURE_THRESHOLD_MIN = 1;
/** 熔断阈值上限 */
export const HOOK_BREAKER_FAILURE_THRESHOLD_MAX = 100;
/** 熔断恢复窗口下限（毫秒） */
export const HOOK_BREAKER_RECOVERY_MS_MIN = 0;
/** 熔断恢复窗口上限（毫秒） */
export const HOOK_BREAKER_RECOVERY_MS_MAX = 3_600_000;

/** 归一化后的单条钩子配置 */
export interface HookConfigEntry {
  /** 钩子名（配置缺省时按序号生成） */
  name: string;
  /** 钩子类型 */
  kind: HookKind;
  /** 工具名匹配器（`*` 表示全部工具） */
  matcher: string;
  /** 子进程命令 */
  command: string;
  /** 执行超时（毫秒） */
  timeoutMs: number;
  /** 是否启用（缺省启用） */
  enabled: boolean;
}

/** 熔断配置（连续失败达到阈值后临时放行，恢复窗口后可重试） */
export interface HookCircuitBreakerConfig {
  /** 连续失败阈值 */
  failureThreshold: number;
  /** 恢复窗口（毫秒） */
  recoveryMs: number;
}

/** 归一化后的钩子配置 */
export interface HooksConfig {
  /** 配置版本（当前固定 1） */
  version: number;
  /** 失败策略（缺省 fail-open，与既有行为一致） */
  failurePolicy: HookFailurePolicy;
  /** 熔断配置 */
  circuitBreaker: HookCircuitBreakerConfig;
  /** 钩子条目（保持配置顺序） */
  hooks: HookConfigEntry[];
}

/**
 * 创建空钩子配置（含默认失败策略与熔断参数）
 *
 * @returns 空配置
 */
export function createEmptyHooksConfig(): HooksConfig {
  return {
    version: 1,
    failurePolicy: DEFAULT_HOOK_FAILURE_POLICY,
    circuitBreaker: {
      failureThreshold: DEFAULT_HOOK_BREAKER_FAILURE_THRESHOLD,
      recoveryMs: DEFAULT_HOOK_BREAKER_RECOVERY_MS,
    },
    hooks: [],
  };
}

/** 配置解析结论 */
export interface HooksConfigParseResult {
  /** 归一化配置（非法条目已剔除） */
  config: HooksConfig;
  /** 逐条非法原因 */
  errors: string[];
}

/** 合法钩子类型集合 */
const HOOK_KINDS: ReadonlySet<string> = new Set<HookKind>([
  'pre-tool',
  'post-tool',
  'session-end',
  'pre-shutdown',
]);

/**
 * 解析钩子配置原文
 *
 * @param raw JSON.parse 后的原始对象
 * @returns 归一化配置与逐条错误
 */
export function parseHooksConfig(raw: unknown): HooksConfigParseResult {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { config: createEmptyHooksConfig(), errors: ['配置根必须是对象'] };
  }
  const root = raw as Record<string, unknown>;
  const rawHooks = Array.isArray(root.hooks) ? root.hooks : [];
  if (!Array.isArray(root.hooks)) {
    errors.push('hooks 必须是数组');
  }
  const hooks: HookConfigEntry[] = [];
  rawHooks.forEach((item, index) => {
    const entry = normalizeEntry(item, index, errors);
    if (entry) {
      hooks.push(entry);
    }
  });
  return {
    config: {
      version: 1,
      failurePolicy: normalizeFailurePolicy(root.failurePolicy),
      circuitBreaker: normalizeCircuitBreaker(root.circuitBreaker),
      hooks,
    },
    errors,
  };
}

/**
 * 解析单条钩子配置
 *
 * @param item 原始条目
 * @param index 条目序号（生成兜底名与错误定位）
 * @param errors 错误收集器
 * @returns 归一化条目或 null（非法）
 */
function normalizeEntry(item: unknown, index: number, errors: string[]): HookConfigEntry | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    errors.push(`hooks[${index}] 必须是对象`);
    return null;
  }
  const record = item as Record<string, unknown>;
  const kindRaw = typeof record.kind === 'string' ? record.kind.trim() : '';
  if (!HOOK_KINDS.has(kindRaw)) {
    errors.push(`hooks[${index}] kind 非法（pre-tool/post-tool/session-end/pre-shutdown）`);
    return null;
  }
  const command = typeof record.command === 'string' ? record.command.trim() : '';
  if (!command || command.length > HOOK_COMMAND_MAX_LENGTH) {
    errors.push(`hooks[${index}] command 缺失或超长`);
    return null;
  }
  const nameRaw = typeof record.name === 'string' ? record.name.trim() : '';
  const name = (nameRaw || `hook-${index + 1}`).slice(0, HOOK_NAME_MAX_LENGTH);
  const matcherRaw = typeof record.matcher === 'string' ? record.matcher.trim() : '';
  const matcher = (matcherRaw || HOOK_MATCHER_ALL).slice(0, HOOK_MATCHER_MAX_LENGTH);
  return {
    name,
    kind: kindRaw as HookKind,
    matcher,
    command,
    timeoutMs: normalizeTimeout(record.timeoutMs),
    enabled: record.enabled !== false,
  };
}

/**
 * 归一化超时值
 *
 * @param raw 原始超时
 * @returns 夹取到合法区间的毫秒值
 */
function normalizeTimeout(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return HOOK_TIMEOUT_DEFAULT_MS;
  }
  return Math.min(HOOK_TIMEOUT_MAX_MS, Math.max(HOOK_TIMEOUT_MIN_MS, Math.round(raw)));
}

/**
 * 归一化失败策略
 *
 * @param raw 原始值
 * @returns 合法策略；非法值回落 fail-open
 */
function normalizeFailurePolicy(raw: unknown): HookFailurePolicy {
  return raw === 'fail-safe' ? 'fail-safe' : DEFAULT_HOOK_FAILURE_POLICY;
}

/**
 * 归一化熔断配置
 *
 * @param raw 原始值
 * @returns 夹取到合法区间的熔断配置
 */
function normalizeCircuitBreaker(raw: unknown): HookCircuitBreakerConfig {
  const record: Record<string, unknown> =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    failureThreshold: clampInteger({
      raw: record.failureThreshold,
      fallback: DEFAULT_HOOK_BREAKER_FAILURE_THRESHOLD,
      min: HOOK_BREAKER_FAILURE_THRESHOLD_MIN,
      max: HOOK_BREAKER_FAILURE_THRESHOLD_MAX,
    }),
    recoveryMs: clampInteger({
      raw: record.recoveryMs,
      fallback: DEFAULT_HOOK_BREAKER_RECOVERY_MS,
      min: HOOK_BREAKER_RECOVERY_MS_MIN,
      max: HOOK_BREAKER_RECOVERY_MS_MAX,
    }),
  };
}

/** 整数夹取入参 */
interface ClampIntegerParams {
  /** 原始值 */
  raw: unknown;
  /** 缺省值 */
  fallback: number;
  /** 下限 */
  min: number;
  /** 上限 */
  max: number;
}

/**
 * 将原始数值夹取为整数
 *
 * @param params 原始值、缺省值与上下限
 * @returns 合法整数
 */
function clampInteger(params: ClampIntegerParams): number {
  if (typeof params.raw !== 'number' || !Number.isFinite(params.raw)) {
    return params.fallback;
  }
  return Math.min(params.max, Math.max(params.min, Math.round(params.raw)));
}

/**
 * 计算配置指纹（按归一化条目顺序与内容）
 *
 * @param config 归一化配置
 * @returns SHA-256 十六进制指纹
 */
export function hooksConfigHash(config: HooksConfig): string {
  const hookEntries = config.hooks.map((hook) => [
    hook.name,
    hook.kind,
    hook.matcher,
    hook.command,
    hook.timeoutMs,
    hook.enabled,
  ]);
  // info 默认失败策略保持既有指纹，避免升级后强制重新审批
  const usesDefaultPolicy =
    config.failurePolicy === DEFAULT_HOOK_FAILURE_POLICY &&
    config.circuitBreaker.failureThreshold === DEFAULT_HOOK_BREAKER_FAILURE_THRESHOLD &&
    config.circuitBreaker.recoveryMs === DEFAULT_HOOK_BREAKER_RECOVERY_MS;
  const canonical = usesDefaultPolicy
    ? JSON.stringify(hookEntries)
    : JSON.stringify({
        hookEntries,
        failurePolicy: config.failurePolicy,
        circuitBreaker: [
          config.circuitBreaker.failureThreshold,
          config.circuitBreaker.recoveryMs,
        ],
      });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * 选取命中指定类型与工具的钩子
 *
 * @param config 归一化配置
 * @param kind 钩子类型
 * @param toolName 工具名（会话结束钩子忽略）
 * @returns 命中且启用的条目
 */
export function selectHooksForTool(
  config: HooksConfig,
  kind: HookKind,
  toolName: string,
): HookConfigEntry[] {
  return config.hooks.filter((hook) => {
    if (!hook.enabled || hook.kind !== kind) {
      return false;
    }
    if (kind === 'session-end' || kind === 'pre-shutdown') {
      return true;
    }
    return hook.matcher === HOOK_MATCHER_ALL || hook.matcher === toolName;
  });
}
