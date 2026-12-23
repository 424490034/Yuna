// info 工具审批交互纯函数：键位保护窗口、空闲超时资格与倒计时换算（便于单测）

/** 审批卡挂载后忽略 Enter 与允许快捷键的保护窗口（毫秒） */
export const APPROVAL_SHORTCUT_ARM_MS = 500;

/** 空闲超时默认关闭（0=不启用），避免默认改变既有审批阻塞行为 */
export const DEFAULT_TOOL_APPROVAL_IDLE_TIMEOUT_MS = 0;

/**
 * 显式要求审批的破坏性操作：即使开启空闲超时也必须保持阻塞，
 * 防止无人值守时被超时逻辑自动拒绝。
 */
const HIGH_RISK_APPROVAL_TOOLS: ReadonlySet<string> = new Set([
  'Bash',
  'run_command',
  'terminal',
  'debug',
  'browser',
  'cua_run_code',
  'cua',
  'delete_path',
  'move_path',
]);

/** 判定审批卡是否已过键位保护窗口（armedAt 为挂载时给出的时间点） */
export function isApprovalShortcutArmed(armedAt: number, now: number): boolean {
  return now >= armedAt;
}

/** 归一化空闲超时配置：非有限数或负数按关闭处理 */
export function normalizeToolApprovalIdleTimeoutMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_TOOL_APPROVAL_IDLE_TIMEOUT_MS;
  }
  return Math.floor(value);
}

/** 空闲超时资格入参 */
export interface ApprovalIdleTimeoutEligibility {
  /** 工具名 */
  toolName: string;
  /** 是否恢复态门（重启后悬挂，需人工确认） */
  interrupted?: boolean;
  /** 降级原因（快照损坏/上下文缺失） */
  interruptedReason?: string;
  /** 回写失败提示（存在时保留卡片重试） */
  submitError?: string;
  /** 已配置的空闲超时（毫秒，0=关闭） */
  timeoutMs: number;
}

/** 判定当前审批卡是否允许空闲超时自动拒绝（关闭、高风险、恢复/降级场景一律不参与） */
export function isApprovalIdleTimeoutEligible(input: ApprovalIdleTimeoutEligibility): boolean {
  if (input.timeoutMs <= 0) {
    return false;
  }
  if (input.interrupted || input.interruptedReason || input.submitError) {
    return false;
  }
  return !HIGH_RISK_APPROVAL_TOOLS.has(input.toolName);
}

/** 换算剩余秒数（向上取整，最小 0） */
export function remainingApprovalSeconds(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
