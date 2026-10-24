/**
 * 工作区钩子审批状态内核：纯函数管理「工作区 + 配置指纹」维度的信任记录。
 *
 * 口径：
 * - 审批以 `工作区规范化路径 + 配置指纹` 为键，配置任意变化自动失效；
 * - 无工作区时不产生审批记录（钩子仅在工作区场景生效）。
 */

/** 单条审批记录 */
export interface HooksApprovalRecord {
  /** 工作区规范化路径 */
  workspace: string;
  /** 配置指纹 */
  configHash: string;
  /** 审批时间戳（毫秒） */
  approvedAt: number;
  /** 审批时钩子数量 */
  hookCount: number;
}

/** 审批状态文件内容 */
export interface HooksApprovalState {
  /** 版本号 */
  version: 1;
  /** 键 → 记录 */
  entries: Record<string, HooksApprovalRecord>;
}

/** 审批键入参 */
export interface HooksApprovalKeyInput {
  /** 工作区根（null/空串返回空键） */
  workspaceRoot: string | null;
  /** 配置指纹 */
  configHash: string;
}

/** 审批状态文件版本 */
export const HOOKS_APPROVAL_VERSION = 1;

/**
 * 规范化工作区键（统一 POSIX 分隔与小写，跨平台稳定）
 *
 * @param workspaceRoot 工作区根
 * @returns 规范化键；无效输入返回空串
 */
export function normalizeWorkspaceKey(workspaceRoot: string | null): string {
  const trimmed = workspaceRoot?.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/**
 * 构造审批键
 *
 * @param input 工作区与配置指纹
 * @returns 审批键；任一部分缺失返回空串
 */
export function hooksApprovalKey(input: HooksApprovalKeyInput): string {
  const workspace = normalizeWorkspaceKey(input.workspaceRoot);
  const hash = input.configHash.trim();
  if (!workspace || !hash) {
    return '';
  }
  return `${workspace}::${hash}`;
}

/** 创建空审批状态 */
export function createEmptyApprovalState(): HooksApprovalState {
  return { version: HOOKS_APPROVAL_VERSION, entries: {} };
}

/**
 * 解析审批状态原文（非法输入降级为空状态）
 *
 * @param raw JSON.parse 后的原始对象
 * @returns 审批状态
 */
export function parseApprovalState(raw: unknown): HooksApprovalState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyApprovalState();
  }
  const entriesRaw = (raw as { entries?: unknown }).entries;
  if (!entriesRaw || typeof entriesRaw !== 'object' || Array.isArray(entriesRaw)) {
    return createEmptyApprovalState();
  }
  const entries: Record<string, HooksApprovalRecord> = {};
  for (const [key, value] of Object.entries(entriesRaw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const record = value as Record<string, unknown>;
    const workspace = typeof record.workspace === 'string' ? record.workspace : '';
    const configHash = typeof record.configHash === 'string' ? record.configHash : '';
    const approvedAt = typeof record.approvedAt === 'number' && Number.isFinite(record.approvedAt)
      ? record.approvedAt
      : 0;
    const hookCount = typeof record.hookCount === 'number' && Number.isFinite(record.hookCount)
      ? Math.max(0, Math.round(record.hookCount))
      : 0;
    if (!key || !workspace || !configHash) {
      continue;
    }
    entries[key] = { workspace, configHash, approvedAt, hookCount };
  }
  return { version: HOOKS_APPROVAL_VERSION, entries };
}

/**
 * 判断指定工作区与配置是否已审批
 *
 * @param state 审批状态
 * @param input 工作区与配置指纹
 * @returns 是否已审批
 */
export function isHooksApproved(state: HooksApprovalState, input: HooksApprovalKeyInput): boolean {
  const key = hooksApprovalKey(input);
  return key !== '' && state.entries[key] !== undefined;
}

/**
 * 写入审批记录（返回新状态，不修改入参）
 *
 * @param state 审批状态
 * @param input 工作区、配置指纹与钩子数量
 * @returns 新审批状态；无效入参原样返回
 */
export function grantHooksApproval(
  state: HooksApprovalState,
  input: HooksApprovalKeyInput & { hookCount: number; now?: number },
): HooksApprovalState {
  const key = hooksApprovalKey(input);
  if (!key) {
    return state;
  }
  const workspace = normalizeWorkspaceKey(input.workspaceRoot);
  return {
    version: HOOKS_APPROVAL_VERSION,
    entries: {
      ...state.entries,
      [key]: {
        workspace,
        configHash: input.configHash,
        approvedAt: input.now ?? Date.now(),
        hookCount: Math.max(0, Math.round(input.hookCount)),
      },
    },
  };
}

/**
 * 清除指定审批记录（返回新状态）
 *
 * @param state 审批状态
 * @param input 工作区与配置指纹
 * @returns 新审批状态
 */
export function revokeHooksApproval(
  state: HooksApprovalState,
  input: HooksApprovalKeyInput,
): HooksApprovalState {
  const key = hooksApprovalKey(input);
  if (!key || state.entries[key] === undefined) {
    return state;
  }
  const entries = { ...state.entries };
  delete entries[key];
  return { version: HOOKS_APPROVAL_VERSION, entries };
}

/**
 * 清除指定工作区的全部审批记录（返回新状态）
 *
 * @param state 审批状态
 * @param workspaceRoot 工作区根
 * @returns 新审批状态
 */
export function revokeWorkspaceApprovals(
  state: HooksApprovalState,
  workspaceRoot: string | null,
): HooksApprovalState {
  const workspace = normalizeWorkspaceKey(workspaceRoot);
  if (!workspace) {
    return state;
  }
  const entries = Object.fromEntries(
    Object.entries(state.entries).filter(([, record]) => record.workspace !== workspace),
  );
  return { version: HOOKS_APPROVAL_VERSION, entries };
}
