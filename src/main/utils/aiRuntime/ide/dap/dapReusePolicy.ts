/**
 * DAP 会话复用策略配置
 *
 * 口径：
 * - 默认启用复用，能力缓存存活 30 分钟、容量 32 条；
 * - 配置文件 `reuse` 段可覆盖，环境变量再覆盖，程序化注入优先级最高；
 * - 非法值忽略并保留上一优先级结果，避免坏配置放大风险。
 */

import { existsSync } from 'node:fs';
import { dapConfigFilePaths, parseDapConfigFile } from './dapConfigCore';
import { DAP_REUSE_CAPABILITY_CACHE_MAX } from './dapReuseCapability';

/** 能力缓存默认存活时长（毫秒） */
export const DAP_REUSE_CAPABILITY_TTL_MS = 30 * 60_000;

/** 复用策略 */
export interface DapReusePolicy {
  /** 是否启用会话复用 */
  enabled: boolean;
  /** 能力缓存存活时长（毫秒，0 表示不过期） */
  capabilityCacheTtlMs: number;
  /** 能力缓存条目上限 */
  capabilityCacheMax: number;
}

/** 默认复用策略 */
export const DAP_REUSE_DEFAULT_POLICY: DapReusePolicy = {
  enabled: true,
  capabilityCacheTtlMs: DAP_REUSE_CAPABILITY_TTL_MS,
  capabilityCacheMax: DAP_REUSE_CAPABILITY_CACHE_MAX,
};

/** 策略解析输入 */
export interface DapReusePolicyResolveInput {
  /** 配置段（按优先级从低到高） */
  sections?: unknown[];
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 程序化覆盖（最高优先级） */
  overrides?: Partial<DapReusePolicy>;
}

/** 策略加载输入 */
export interface DapReusePolicyLoadInput {
  /** 工作目录 */
  cwd: string;
  /** 环境变量 */
  env?: NodeJS.ProcessEnv;
  /** 程序化覆盖（最高优先级） */
  overrides?: Partial<DapReusePolicy>;
}

/** 读取数值字段：非有限值或低于下限时忽略 */
function readNumber(value: unknown, min: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min
    ? value
    : undefined;
}

/** 读取环境变量数值字段：空串与非法值忽略 */
function readEnvNumber(value: string | undefined, min: number): number | undefined {
  const raw = value?.trim();
  if (!raw) {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= min ? parsed : undefined;
}

/** 读取环境变量布尔字段 */
function readEnvBoolean(value: string | undefined): boolean | undefined {
  const raw = value?.trim().toLowerCase();
  if (raw === '1' || raw === 'true') {
    return true;
  }
  if (raw === '0' || raw === 'false') {
    return false;
  }
  return undefined;
}

/** 取出配置对象中的 reuse 段 */
function reuseSection(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const section = (value as Record<string, unknown>).reuse;
  if (!section || typeof section !== 'object' || Array.isArray(section)) {
    return undefined;
  }
  return section as Record<string, unknown>;
}

/** 应用单个 reuse 配置段 */
function applySection(policy: DapReusePolicy, section: Record<string, unknown>): void {
  if (typeof section.enabled === 'boolean') {
    policy.enabled = section.enabled;
  }
  const ttl = readNumber(section.capabilityCacheTtlMs, 0);
  if (ttl !== undefined) {
    policy.capabilityCacheTtlMs = ttl;
  }
  const max = readNumber(section.capabilityCacheMax, 1);
  if (max !== undefined) {
    policy.capabilityCacheMax = Math.floor(max);
  }
}

/** 应用环境变量覆盖 */
function applyEnv(policy: DapReusePolicy, env: NodeJS.ProcessEnv): void {
  const enabled = readEnvBoolean(env.YUNA_DAP_REUSE_ENABLED);
  if (enabled !== undefined) {
    policy.enabled = enabled;
  }
  const ttl = readEnvNumber(env.YUNA_DAP_REUSE_CACHE_TTL_MS, 0);
  if (ttl !== undefined) {
    policy.capabilityCacheTtlMs = ttl;
  }
  const max = readEnvNumber(env.YUNA_DAP_REUSE_CACHE_MAX, 1);
  if (max !== undefined) {
    policy.capabilityCacheMax = Math.floor(max);
  }
}

/** 应用程序化覆盖 */
function applyOverrides(policy: DapReusePolicy, overrides?: Partial<DapReusePolicy>): void {
  if (!overrides) {
    return;
  }
  if (typeof overrides.enabled === 'boolean') {
    policy.enabled = overrides.enabled;
  }
  const ttl = readNumber(overrides.capabilityCacheTtlMs, 0);
  if (ttl !== undefined) {
    policy.capabilityCacheTtlMs = ttl;
  }
  const max = readNumber(overrides.capabilityCacheMax, 1);
  if (max !== undefined) {
    policy.capabilityCacheMax = Math.floor(max);
  }
}

/**
 * 合并复用策略：默认值 → 配置段 → 环境变量 → 程序化覆盖。
 * @param input 解析输入
 * @returns 合并后的策略
 */
export function resolveDapReusePolicy(input: DapReusePolicyResolveInput = {}): DapReusePolicy {
  const policy: DapReusePolicy = { ...DAP_REUSE_DEFAULT_POLICY };
  for (const section of input.sections ?? []) {
    const reuse = reuseSection(section);
    if (reuse) {
      applySection(policy, reuse);
    }
  }
  applyEnv(policy, input.env ?? process.env);
  applyOverrides(policy, input.overrides);
  return policy;
}

/**
 * 从工作区配置链加载复用策略。
 * @param input 加载输入
 * @returns 合并后的策略
 */
export function loadDapReusePolicy(input: DapReusePolicyLoadInput): DapReusePolicy {
  const sections: unknown[] = [];
  for (const file of dapConfigFilePaths(input.cwd)) {
    if (!existsSync(file)) {
      continue;
    }
    try {
      sections.push(parseDapConfigFile(file));
    } catch {
      // info 配置损坏时跳过，保留上一优先级结果
    }
  }
  return resolveDapReusePolicy({
    sections,
    ...(input.env ? { env: input.env } : {}),
    ...(input.overrides ? { overrides: input.overrides } : {}),
  });
}
