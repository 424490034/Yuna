/**
 * cordisPermissionSync — IDE 三档命令权限与 dsh 会话沙箱/审批策略同步。
 *
 * 职责：
 *   1. 把 IDE 的 shellPermissionMode 映射为官方沙箱模式 + 审批策略
 *      （always → danger-full-access + never；rules / ask_every_time → workspace-write + ask）
 *   2. 经会话事件 `sandbox/mode` 驱动官方 sandboxPolicy 投影，同时写入宿主 approval 策略覆盖
 *   3. 按当前覆盖值比对，避免重复追加事件或重复写入策略
 *
 * 约束：
 *   - 只做策略同步，不发起审批、不修改工具入参
 *   - 根上下文或服务缺失时安全跳过；同步异常不影响工具执行
 *   - 事件与覆盖均按会话对象隔离，不跨会话串扰
 */
import { aiLogger } from '../../../../../logger';
import type { CordisApprovalPolicy } from './cordisApprovalService';
import { getDshAgentFacade, getDshBoundRootContext } from './dshSessionCompat';

/** IDE 命令权限三档（与安全设置快照一致） */
export type CordisShellPermissionMode = 'always' | 'rules' | 'ask_every_time';

/** 官方沙箱模式（与 dsh-sandbox-policy 词表一致） */
export type CordisSandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access';

/** 权限同步入参 */
export interface CordisPermissionSyncInput {
  /** 会话线程 id */
  threadId: string;
  /** 会话工作区根 */
  workspaceRoot?: string | null;
  /** IDE 当前命令权限档位 */
  shellPermissionMode?: CordisShellPermissionMode;
}

/** 三档权限映射后的会话策略 */
export interface CordisResolvedPermissionPolicy {
  /** 会话沙箱模式 */
  sandboxMode: CordisSandboxMode;
  /** 会话审批策略 */
  approvalPolicy: CordisApprovalPolicy;
}

/** 沙箱策略服务最小读取面 */
interface SandboxPolicyTarget {
  /** 读取会话级沙箱模式覆盖 */
  overrideOf?: (session: unknown) => unknown;
}

/** 审批策略服务最小读写面 */
interface ApprovalPolicyTarget {
  /** 读取会话级审批策略覆盖 */
  overrideOf?: (session: unknown) => unknown;
  /** 写入会话级审批策略覆盖 */
  setPolicy?: (agent: { session: unknown }, policy: CordisApprovalPolicy) => void;
}

/** 会话门面的事件追加面 */
interface SessionAppendTarget {
  /** 追加一条会话事件 */
  append?: (type: string, data?: unknown) => unknown;
}

/**
 * 将 IDE 命令权限档位映射为会话沙箱模式与审批策略
 *
 * @param mode IDE 命令权限档位
 * @returns 对应的会话策略
 */
export function resolveCordisPermissionPolicy(
  mode: CordisShellPermissionMode,
): CordisResolvedPermissionPolicy {
  if (mode === 'always') {
    return { sandboxMode: 'danger-full-access', approvalPolicy: 'never' };
  }
  return { sandboxMode: 'workspace-write', approvalPolicy: 'ask' };
}

/**
 * 从根上下文读取服务（优先 ctx.get，回落同名属性）
 *
 * @param root 根上下文
 * @param name 服务键
 * @returns 服务实例或 undefined
 */
function readRootService<T>(root: unknown, name: string): T | undefined {
  if (!root || typeof root !== 'object') {
    return undefined;
  }
  const record = root as Record<string, unknown>;
  try {
    if (typeof record.get === 'function') {
      const value = (record.get as (key: string) => unknown).call(root, name);
      if (value !== undefined && value !== null) {
        return value as T;
      }
    }
  } catch {
    // info 服务读取异常时回落同名属性
  }
  const direct = record[name];
  return direct === null ? undefined : (direct as T | undefined);
}

/**
 * 同步会话沙箱模式：覆盖值与目标不同才追加 `sandbox/mode` 事件
 *
 * @param root 根上下文
 * @param session 会话对象
 * @param sandboxMode 目标沙箱模式
 */
function syncSandboxMode(root: unknown, session: unknown, sandboxMode: CordisSandboxMode): void {
  const sandboxPolicy = readRootService<SandboxPolicyTarget>(root, 'sandboxPolicy');
  if (!sandboxPolicy || typeof sandboxPolicy.overrideOf !== 'function') {
    return;
  }
  if (sandboxPolicy.overrideOf(session) === sandboxMode) {
    return;
  }
  const append = (session as SessionAppendTarget | null)?.append;
  if (typeof append !== 'function') {
    return;
  }
  append.call(session, 'sandbox/mode', { mode: sandboxMode });
}

/**
 * 同步会话审批策略：覆盖值与目标不同才写入宿主 approval 服务
 *
 * @param root 根上下文
 * @param session 会话对象
 * @param approvalPolicy 目标审批策略
 */
function syncApprovalPolicy(
  root: unknown,
  session: unknown,
  approvalPolicy: CordisApprovalPolicy,
): void {
  const approval = readRootService<ApprovalPolicyTarget>(root, 'approval');
  if (!approval || typeof approval.overrideOf !== 'function' || typeof approval.setPolicy !== 'function') {
    return;
  }
  if (approval.overrideOf(session) === approvalPolicy) {
    return;
  }
  approval.setPolicy({ session }, approvalPolicy);
}

/**
 * 把 IDE 命令权限同步到当前会话（工具执行入口调用）
 *
 * @param input 会话标识、工作区与权限档位
 */
export function syncCordisSessionPermission(input: CordisPermissionSyncInput): void {
  const mode = input.shellPermissionMode;
  if (!input.threadId || !mode) {
    return;
  }
  try {
    const root = getDshBoundRootContext();
    if (!root) {
      return;
    }
    const desired = resolveCordisPermissionPolicy(mode);
    const facade = getDshAgentFacade(input.threadId, input.workspaceRoot ?? null);
    syncSandboxMode(root, facade.session, desired.sandboxMode);
    syncApprovalPolicy(root, facade.session, desired.approvalPolicy);
  } catch (error) {
    aiLogger.warn(
      `[cordis] sync session permission failed: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
