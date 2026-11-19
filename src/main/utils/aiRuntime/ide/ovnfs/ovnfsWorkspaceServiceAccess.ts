/**
 * OVNFS 工作区服务访问校验
 *
 * 职责：读取挂载上下文、执行真实路径与符号链接校验、套用访问策略，
 * 并把底层拒绝统一转换为服务失败结果。
 */
import type { OvnfsMountRegistry, OvnfsMountSnapshot } from './ovnfsMountCore';
import {
  resolveWorkspaceVirtualPath,
  type OvnfsVirtualMount,
} from './ovnfsPathCore';
import {
  judgeOvnfsAccess,
  type OvnfsAccessDecision,
  type OvnfsAccessMode,
  type OvnfsPolicy,
} from './ovnfsPolicyCore';
import type {
  OvnfsWorkspaceErrorCode,
  OvnfsWorkspaceFailure,
  OvnfsWorkspaceResolved,
} from './ovnfsWorkspaceServiceTypes';

/** 已通过挂载校验的访问上下文 */
export interface OvnfsWorkspaceContext {
  /** 虚拟挂载定义 */
  mount: OvnfsVirtualMount;
  /** 当前访问策略 */
  policy: OvnfsPolicy;
  /** 原始挂载快照 */
  snapshot: OvnfsMountSnapshot;
}

/** 挂载上下文读取结果 */
export type OvnfsWorkspaceContextOutcome =
  | { ok: true; context: OvnfsWorkspaceContext }
  | { ok: false; failure: OvnfsWorkspaceFailure };

/** 真实路径解析结果 */
export type OvnfsWorkspaceResolvedOutcome =
  | { ok: true; context: OvnfsWorkspaceContext; resolved: OvnfsWorkspaceResolved }
  | { ok: false; failure: OvnfsWorkspaceFailure };

/**
 * 构建服务失败结果
 *
 * @param code 稳定错误码
 * @param reason 可读原因
 * @param pathCode 底层路径码
 * @returns 失败结果
 */
export function createWorkspaceFailure(
  code: OvnfsWorkspaceErrorCode,
  reason: string,
  pathCode?: OvnfsWorkspaceFailure['pathCode'],
): OvnfsWorkspaceFailure {
  return pathCode ? { ok: false, code, reason, pathCode } : { ok: false, code, reason };
}

/** 构建 OVNFS 禁用失败 */
export function disabledFailure(): OvnfsWorkspaceFailure {
  return createWorkspaceFailure('disabled', 'OVNFS 未启用，无法访问虚拟工作区');
}

/**
 * 读取当前挂载上下文
 *
 * @param registry 挂载注册表
 * @returns 上下文或未挂载失败
 */
export function readWorkspaceContext(registry: OvnfsMountRegistry): OvnfsWorkspaceContextOutcome {
  const snapshot = registry.current();
  if (!snapshot) {
    return { ok: false, failure: createWorkspaceFailure('not_mounted', '当前没有可用挂载') };
  }
  return {
    ok: true,
    context: {
      snapshot,
      mount: { workspaceRoot: snapshot.workspaceRoot, virtualRoot: snapshot.virtualRoot },
      policy: snapshot.policy,
    },
  };
}

/**
 * 把策略判定转换为服务失败
 *
 * @param decision 策略判定
 * @returns 失败结果
 */
function policyFailure(decision: OvnfsAccessDecision): OvnfsWorkspaceFailure {
  return createWorkspaceFailure(decision.code ?? 'path_rejected', decision.reason, decision.pathCode);
}

/**
 * 解析虚拟路径并完成真实符号链接校验
 *
 * 禁用状态在任何文件系统访问之前短路；路径不存在时由路径核心
 * 解析最近已存在祖先，仍可阻止父级链接逃逸。
 *
 * @param input.registry 挂载注册表
 * @param input.virtualPath 目标虚拟路径，缺省为虚拟根
 * @returns 解析结果或失败
 */
export async function resolveWorkspaceTarget(input: {
  registry: OvnfsMountRegistry;
  virtualPath?: string;
}): Promise<OvnfsWorkspaceResolvedOutcome> {
  const contextOutcome = readWorkspaceContext(input.registry);
  if (!contextOutcome.ok) return contextOutcome;
  const { context } = contextOutcome;
  if (!context.policy.enabled) {
    return { ok: false, failure: disabledFailure() };
  }
  const virtualPath = input.virtualPath ?? context.mount.virtualRoot;
  const resolved = await resolveWorkspaceVirtualPath({ mount: context.mount, virtualPath });
  if (!resolved.ok) {
    return { ok: false, failure: createWorkspaceFailure(resolved.code, resolved.reason) };
  }
  return { ok: true, context, resolved };
}

/**
 * 套用访问策略，允许时返回 undefined
 *
 * @param input.context 访问上下文
 * @param input.resolved 已通过真实路径校验的映射结果
 * @param input.access 访问模式
 * @param input.sizeBytes 目标内容字节数
 * @returns 拒绝时返回失败结果
 */
export function enforceWorkspacePolicy(input: {
  context: OvnfsWorkspaceContext;
  resolved: OvnfsWorkspaceResolved;
  access: OvnfsAccessMode;
  sizeBytes?: number;
}): OvnfsWorkspaceFailure | undefined {
  const decision = judgeOvnfsAccess({
    policy: input.context.policy,
    request: {
      mount: input.context.mount,
      virtualPath: input.resolved.virtualPath,
      access: input.access,
      ...(input.sizeBytes === undefined ? {} : { sizeBytes: input.sizeBytes }),
    },
  });
  return decision.ok ? undefined : policyFailure(decision);
}
