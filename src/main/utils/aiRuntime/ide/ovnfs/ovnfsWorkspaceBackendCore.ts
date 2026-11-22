/**
 * OVNFS 工作区后端选择核心
 *
 * 职责：在既有 git worktree 隔离与 OVNFS 工作区服务之间做显式选择。
 * OVNFS 默认关闭，未启用时始终沿用 worktree；启用但不可用时
 * 明确标记回退，不做静默切换。
 */
import {
  decideOvnfsIsolation,
  normalizeOvnfsPolicy,
  type OvnfsIsolationBackend,
  type OvnfsIsolationReason,
  type OvnfsPolicyInput,
} from './ovnfsPolicyCore';

/** 后端选择入参 */
export interface OvnfsWorkspaceBackendInput {
  /** 原始策略输入，缺省为 OVNFS 关闭 */
  policy?: OvnfsPolicyInput;
  /** OVNFS 适配是否可用，缺省 false */
  ovnfsAvailable?: boolean;
  /** worktree 是否可用，缺省 true */
  worktreeAvailable?: boolean;
}

/** 后端选择结果 */
export interface OvnfsWorkspaceBackendSelection {
  /** 是否得到可用后端 */
  ok: boolean;
  /** 选中的后端 */
  backend: OvnfsIsolationBackend;
  /** 选择原因 */
  reason: OvnfsIsolationReason;
  /** 是否为启用 OVNFS 后的显式回退 */
  fallback: boolean;
  /** 可读说明 */
  message: string;
}

/**
 * 按原因生成选择说明
 *
 * @param reason 选择原因
 * @returns 说明文本
 */
function describeReason(reason: OvnfsIsolationReason): string {
  switch (reason) {
    case 'ovnfs_enabled':
      return 'OVNFS 已启用，使用工作区服务后端';
    case 'ovnfs_unavailable':
      return 'OVNFS 已请求启用但当前不可用，显式回退 git worktree 隔离';
    case 'no_backend':
      return 'OVNFS 与 git worktree 均不可用，无法建立隔离后端';
    default:
      return 'OVNFS 默认关闭，继续使用 git worktree 隔离';
  }
}

/**
 * 选择工作区隔离后端
 *
 * 缺省策略为 OVNFS 关闭；只有显式 enabled=true 且适配可用时才选择
 * OVNFS，否则保持或回退 worktree，并通过 fallback 暴露回退事实。
 *
 * @param input 选择入参
 * @returns 后端选择结果
 */
export function selectOvnfsWorkspaceBackend(
  input: OvnfsWorkspaceBackendInput = {},
): OvnfsWorkspaceBackendSelection {
  const policy = normalizeOvnfsPolicy(input.policy);
  const decision = decideOvnfsIsolation({
    policy,
    ovnfsAvailable: input.ovnfsAvailable === true,
    worktreeAvailable: input.worktreeAvailable,
  });
  return {
    ok: decision.ok,
    backend: decision.backend,
    reason: decision.reason,
    fallback: policy.enabled && decision.reason === 'ovnfs_unavailable',
    message: describeReason(decision.reason),
  };
}
