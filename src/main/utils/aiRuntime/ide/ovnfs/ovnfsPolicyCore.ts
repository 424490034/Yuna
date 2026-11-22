/**
 * OVNFS 访问策略核心
 *
 * 职责：定义默认关闭的虚拟工作区策略，处理显式启用、允许根、读写模式、
 * 文件大小与网络访问判定，并给出与既有 worktree 隔离共存的默认后端选择。
 * OVNFS 始终是可选项，未启用时完全沿用 worktree。
 */
import path from 'node:path';
import {
  isPathInsideRoot,
  toWorkspaceRelative,
  type OvnfsPathErrorCode,
  type OvnfsVirtualMount,
} from './ovnfsPathCore';

/** 访问模式 */
export type OvnfsAccessMode = 'read' | 'write';

/** 归一后的 OVNFS 策略 */
export interface OvnfsPolicy {
  /** 是否启用 OVNFS，默认 false */
  enabled: boolean;
  /** 允许访问的真实根目录列表 */
  allowedRoots: readonly string[];
  /** 允许的最高访问模式 */
  accessMode: OvnfsAccessMode;
  /** 单文件最大字节数 */
  maxFileSizeBytes: number;
  /** 是否允许网络访问，默认 false */
  allowNetwork: boolean;
}

/** 原始策略输入 */
export interface OvnfsPolicyInput {
  /** 原始启用值 */
  enabled?: unknown;
  /** 原始允许根列表 */
  allowedRoots?: unknown;
  /** 原始访问模式 */
  accessMode?: unknown;
  /** 原始单文件大小上限 */
  maxFileSizeBytes?: unknown;
  /** 原始网络开关 */
  allowNetwork?: unknown;
}

/** 策略拒绝码 */
export type OvnfsPolicyDenyCode =
  | 'disabled'
  | 'path_rejected'
  | 'no_allowed_roots'
  | 'root_escape'
  | 'write_denied'
  | 'file_too_large'
  | 'network_denied';

/** 访问判定结果 */
export interface OvnfsAccessDecision {
  /** 是否允许 */
  ok: boolean;
  /** 拒绝码 */
  code?: OvnfsPolicyDenyCode;
  /** 判定说明 */
  reason: string;
  /** 路径拒绝时的底层错误码 */
  pathCode?: OvnfsPathErrorCode;
}

/** 访问请求 */
export interface OvnfsAccessRequest {
  /** 虚拟挂载定义 */
  mount: OvnfsVirtualMount;
  /** 目标虚拟路径 */
  virtualPath: string;
  /** 请求的访问模式 */
  access: OvnfsAccessMode;
  /** 目标文件大小 */
  sizeBytes?: number;
  /** 是否需要网络 */
  requiresNetwork?: boolean;
}

/** 隔离后端 */
export type OvnfsIsolationBackend = 'worktree' | 'ovnfs';

/** 隔离后端决策原因 */
export type OvnfsIsolationReason = 'ovnfs_disabled' | 'ovnfs_enabled' | 'ovnfs_unavailable' | 'no_backend';

/** 隔离后端决策 */
export interface OvnfsIsolationDecision {
  /** 是否得到可用后端 */
  ok: boolean;
  /** 选择的后端 */
  backend: OvnfsIsolationBackend;
  /** 决策原因 */
  reason: OvnfsIsolationReason;
}

/** 默认单文件大小上限（5 MiB） */
export const DEFAULT_OVNFS_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

/** 按平台规则判断两个绝对路径是否相同 */
function isSamePath(a: string, b: string): boolean {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** 归一允许根列表，过滤非字符串与空值并去重 */
function normalizeAllowedRoots(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const roots: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const resolved = path.resolve(trimmed);
    if (!roots.some((root) => isSamePath(root, resolved))) roots.push(resolved);
  }
  return roots;
}

/** 归一单文件大小上限 */
function normalizeMaxFileSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_OVNFS_MAX_FILE_SIZE_BYTES;
  }
  const normalized = Math.floor(value);
  return normalized > 0 ? normalized : DEFAULT_OVNFS_MAX_FILE_SIZE_BYTES;
}

/**
 * 归一 OVNFS 策略
 *
 * 缺省启用值为 false，缺省访问模式为只读，缺省网络访问为拒绝。
 * 非布尔启用值一律视为关闭，保证默认行为不漂移。
 *
 * @param input 原始策略输入
 * @returns 归一后的策略
 */
export function normalizeOvnfsPolicy(input: OvnfsPolicyInput = {}): OvnfsPolicy {
  return {
    enabled: input.enabled === true,
    allowedRoots: normalizeAllowedRoots(input.allowedRoots),
    accessMode: input.accessMode === 'write' ? 'write' : 'read',
    maxFileSizeBytes: normalizeMaxFileSize(input.maxFileSizeBytes),
    allowNetwork: input.allowNetwork === true,
  };
}

/**
 * 判定一次虚拟工作区访问
 *
 * 判定顺序固定为：启用状态、网络、路径映射、允许根、写权限、文件大小。
 * 顺序稳定，同一请求始终返回相同拒绝码。
 *
 * @param input.policy 已归一策略
 * @param input.request 访问请求
 * @returns 访问判定
 */
export function judgeOvnfsAccess(input: {
  policy: OvnfsPolicy;
  request: OvnfsAccessRequest;
}): OvnfsAccessDecision {
  const { policy, request } = input;
  if (!policy.enabled) {
    return { ok: false, code: 'disabled', reason: 'OVNFS 未启用，继续使用 worktree 隔离' };
  }
  if (request.requiresNetwork === true && !policy.allowNetwork) {
    return { ok: false, code: 'network_denied', reason: '策略不允许网络访问' };
  }
  const mapped = toWorkspaceRelative({ mount: request.mount, virtualPath: request.virtualPath });
  if (!mapped.ok) {
    return { ok: false, code: 'path_rejected', reason: mapped.reason, pathCode: mapped.code };
  }
  if (policy.allowedRoots.length === 0) {
    return { ok: false, code: 'no_allowed_roots', reason: '未配置允许访问的根目录' };
  }
  const allowed = policy.allowedRoots.some((root) => isPathInsideRoot(root, mapped.absolutePath));
  if (!allowed) {
    return { ok: false, code: 'root_escape', reason: '目标路径不在允许根目录内' };
  }
  if (request.access === 'write' && policy.accessMode !== 'write') {
    return { ok: false, code: 'write_denied', reason: '当前策略只允许读取' };
  }
  if (request.sizeBytes !== undefined && request.sizeBytes > policy.maxFileSizeBytes) {
    return { ok: false, code: 'file_too_large', reason: '目标文件超过大小上限' };
  }
  return { ok: true, reason: '允许访问' };
}

/**
 * 选择任务隔离后端
 *
 * OVNFS 关闭时默认使用 worktree；显式启用且可用时改用 OVNFS；
 * OVNFS 不可用时回退 worktree，两者都不可用时给出不可用结论。
 *
 * @param input.policy 已归一策略
 * @param input.ovnfsAvailable OVNFS 适配是否可用
 * @param input.worktreeAvailable worktree 是否可用，默认 true
 * @returns 后端决策
 */
export function decideOvnfsIsolation(input: {
  policy: OvnfsPolicy;
  ovnfsAvailable: boolean;
  worktreeAvailable?: boolean;
}): OvnfsIsolationDecision {
  const worktreeAvailable = input.worktreeAvailable !== false;
  if (!input.policy.enabled) {
    if (!worktreeAvailable) return { ok: false, backend: 'worktree', reason: 'no_backend' };
    return { ok: true, backend: 'worktree', reason: 'ovnfs_disabled' };
  }
  if (input.ovnfsAvailable) {
    return { ok: true, backend: 'ovnfs', reason: 'ovnfs_enabled' };
  }
  if (worktreeAvailable) {
    return { ok: true, backend: 'worktree', reason: 'ovnfs_unavailable' };
  }
  return { ok: false, backend: 'worktree', reason: 'no_backend' };
}
