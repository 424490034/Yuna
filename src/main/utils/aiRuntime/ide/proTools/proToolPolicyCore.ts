/**
 * proToolPolicyCore — 专业工具调用策略核心
 *
 * 口径：默认关闭、默认拒绝网络、默认拒绝未授权写入；
 * 每次调用返回结构化决策与用户可见原因，运行器按决策中的有效上限执行。
 */

import path from 'node:path';
import type { ProToolId } from './proToolRegistryCore';
import {
  PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES,
  PRO_TOOL_DEFAULT_TIMEOUT_MS,
} from './proToolRunnerCore';

/** 决策代码 */
export type ProToolPolicyCode =
  | 'allowed'
  | 'disabled'
  | 'tool_not_allowed'
  | 'path_not_allowed'
  | 'write_denied'
  | 'network_denied';

/** 调用策略 */
export interface ProToolPolicy {
  /** 是否显式启用专业工具 */
  enabled?: boolean;
  /** 允许调用的工具白名单（空或未配置表示不限制） */
  allowedTools?: readonly ProToolId[];
  /** 允许的工作目录与写入根目录 */
  allowedRoots?: readonly string[];
  /** 最大运行时长（毫秒） */
  maxRuntimeMs?: number;
  /** 最大输出字节 */
  maxOutputBytes?: number;
  /** 只读模式（拒绝一切写入） */
  readOnly?: boolean;
  /** 是否允许网络访问 */
  allowNetwork?: boolean;
}

/** 调用请求 */
export interface ProToolInvocation {
  /** 目标工具 */
  tool: ProToolId;
  /** 工作目录 */
  cwd?: string;
  /** 计划写入的路径 */
  writePaths?: readonly string[];
  /** 是否需要网络 */
  network?: boolean;
  /** 请求超时（毫秒） */
  timeoutMs?: number;
  /** 请求输出上限（字节） */
  maxOutputBytes?: number;
}

/** 调用决策 */
export interface ProToolPolicyDecision {
  /** 是否允许 */
  allowed: boolean;
  /** 决策代码 */
  code: ProToolPolicyCode;
  /** 用户可见原因 */
  reason: string;
  /** 生效运行时长 */
  effectiveTimeoutMs: number;
  /** 生效输出上限 */
  effectiveMaxOutputBytes: number;
}

/** 归一化正数，非法值回退默认值 */
function normalizePositive(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}

/** 计算有效运行时长（策略上限优先） */
function resolveTimeout(policy: ProToolPolicy, invocation: ProToolInvocation): number {
  const ceiling = normalizePositive(policy.maxRuntimeMs, PRO_TOOL_DEFAULT_TIMEOUT_MS);
  const requested = normalizePositive(invocation.timeoutMs, ceiling);
  return Math.min(requested, ceiling);
}

/** 计算有效输出上限（策略上限优先） */
function resolveMaxOutput(policy: ProToolPolicy, invocation: ProToolInvocation): number {
  const ceiling = normalizePositive(policy.maxOutputBytes, PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES);
  const requested = normalizePositive(invocation.maxOutputBytes, ceiling);
  return Math.min(requested, ceiling);
}

/** 判断路径是否位于根目录内（含根目录自身） */
function isWithinRoot(candidate: string, root: string): boolean {
  const absoluteCandidate = path.resolve(candidate);
  const absoluteRoot = path.resolve(root);
  const relative = path.relative(absoluteRoot, absoluteCandidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** 判断路径是否位于任一允许根目录内 */
function isWithinRoots(candidate: string, roots: readonly string[]): boolean {
  return roots.some((root) => isWithinRoot(candidate, root));
}

/** 构造拒绝决策 */
function deny(
  code: ProToolPolicyCode,
  reason: string,
  effectiveTimeoutMs: number,
  effectiveMaxOutputBytes: number,
): ProToolPolicyDecision {
  return { allowed: false, code, reason, effectiveTimeoutMs, effectiveMaxOutputBytes };
}

/**
 * 判断一次专业工具调用是否允许。
 * 检查顺序：启用状态 → 工具白名单 → 网络 → 工作目录 → 写入权限。
 */
export function decideProToolInvocation(
  policy: ProToolPolicy,
  invocation: ProToolInvocation,
): ProToolPolicyDecision {
  const effectiveTimeoutMs = resolveTimeout(policy, invocation);
  const effectiveMaxOutputBytes = resolveMaxOutput(policy, invocation);
  const limits = { effectiveTimeoutMs, effectiveMaxOutputBytes };

  if (policy.enabled !== true) {
    return deny('disabled', '专业工具默认关闭，请先显式启用', limits.effectiveTimeoutMs, limits.effectiveMaxOutputBytes);
  }

  const allowedTools = policy.allowedTools;
  if (allowedTools && allowedTools.length > 0 && !allowedTools.includes(invocation.tool)) {
    return deny(
      'tool_not_allowed',
      `工具 ${invocation.tool} 不在允许列表中`,
      limits.effectiveTimeoutMs,
      limits.effectiveMaxOutputBytes,
    );
  }

  if (invocation.network === true && policy.allowNetwork !== true) {
    return deny(
      'network_denied',
      '网络访问默认禁用，需显式允许后才能调用',
      limits.effectiveTimeoutMs,
      limits.effectiveMaxOutputBytes,
    );
  }

  const roots = policy.allowedRoots ?? [];
  if (roots.length > 0 && invocation.cwd && !isWithinRoots(invocation.cwd, roots)) {
    return deny(
      'path_not_allowed',
      `工作目录不在允许根目录内：${invocation.cwd}`,
      limits.effectiveTimeoutMs,
      limits.effectiveMaxOutputBytes,
    );
  }

  const writePaths = invocation.writePaths ?? [];
  if (writePaths.length > 0) {
    if (policy.readOnly === true) {
      return deny(
        'write_denied',
        '只读策略禁止任何写入操作',
        limits.effectiveTimeoutMs,
        limits.effectiveMaxOutputBytes,
      );
    }
    if (roots.length === 0) {
      return deny(
        'path_not_allowed',
        '未配置允许的写入根目录，默认拒绝写入',
        limits.effectiveTimeoutMs,
        limits.effectiveMaxOutputBytes,
      );
    }
    const outside = writePaths.find((writePath) => !isWithinRoots(writePath, roots));
    if (outside) {
      return deny(
        'path_not_allowed',
        `写入路径不在允许根目录内：${outside}`,
        limits.effectiveTimeoutMs,
        limits.effectiveMaxOutputBytes,
      );
    }
  }

  return {
    allowed: true,
    code: 'allowed',
    reason: `允许调用 ${invocation.tool}`,
    effectiveTimeoutMs: limits.effectiveTimeoutMs,
    effectiveMaxOutputBytes: limits.effectiveMaxOutputBytes,
  };
}
