// info 桌面控制安全门：独立审批键 computer.control、只读模式、无 UI、锁屏/安全桌面/无人值守判定
// info 纯函数无 IO；未知状态一律拒绝（失败关闭），禁止静默降级或假成功

import type { DesktopPlatform, DesktopScreenState } from './types';

/** 独立审批键 */
export const CONTROL_APPROVAL_KEY = 'computer.control' as const;

/** 默认审批决策 */
export const CONTROL_DEFAULT_DECISION = 'always-ask' as const;

/** 输入类动作（需要审批与交互桌面） */
export type ControlActionKind =
  | 'move'
  | 'click'
  | 'type'
  | 'press'
  | 'shortcut'
  | 'drag'
  | 'scroll'
  | 'status'
  | 'stop'
  | 'resume';

/** 安全门拒绝码 */
export type ControlGateCode =
  | 'UNSUPPORTED_PLATFORM'
  | 'HEADLESS_REFUSED'
  | 'READ_ONLY'
  | 'SCREEN_LOCKED'
  | 'SECURE_DESKTOP'
  | 'UNATTENDED_SESSION'
  | 'SCREEN_STATE_UNKNOWN';

/** 安全门入参 */
export interface ControlGateInput {
  /** 动作种类 */
  actionKind: ControlActionKind;
  /** 会话是否处于只读模式（plan/ask/debug 等） */
  readOnlyMode: boolean;
  /** 是否存在可交互 UI（审批卡可弹出） */
  interactiveUi: boolean;
  /** 平台 */
  platform: DesktopPlatform;
  /** 会话与锁屏状态 */
  screenState: DesktopScreenState;
}

/** 安全门结论 */
export interface ControlGateDecision {
  /** 是否允许执行 */
  allowed: boolean;
  /** 独立审批键 */
  approvalKey: typeof CONTROL_APPROVAL_KEY;
  /** 默认审批决策 */
  defaultDecision: typeof CONTROL_DEFAULT_DECISION;
  /** 拒绝码（允许时缺省） */
  code?: ControlGateCode;
  /** 拒绝原因 */
  reason?: string;
  /** 可操作提示 */
  hint?: string;
}

/** 不经输入注入的安全动作（状态查询与停止/恢复） */
const SAFE_ACTION_KINDS: ReadonlySet<ControlActionKind> = new Set([
  'status',
  'stop',
  'resume',
]);

/** 已接入输入注入的平台 */
const INPUT_PLATFORMS: ReadonlySet<DesktopPlatform> = new Set(['win32', 'darwin']);

/** 构造允许结论 */
function allow(): ControlGateDecision {
  return {
    allowed: true,
    approvalKey: CONTROL_APPROVAL_KEY,
    defaultDecision: CONTROL_DEFAULT_DECISION,
  };
}

/** 构造拒绝结论 */
function reject(
  code: ControlGateCode,
  reason: string,
  hint: string,
): ControlGateDecision {
  return {
    allowed: false,
    approvalKey: CONTROL_APPROVAL_KEY,
    defaultDecision: CONTROL_DEFAULT_DECISION,
    code,
    reason,
    hint,
  };
}

/**
 * 解析桌面控制安全门
 * 判定顺序：平台 → 安全动作放行 → 无 UI → 只读模式 → 锁屏/安全桌面 → 无人值守 → 状态未知
 */
export function resolveControlGate(input: ControlGateInput): ControlGateDecision {
  if (SAFE_ACTION_KINDS.has(input.actionKind)) {
    return allow();
  }
  if (!INPUT_PLATFORMS.has(input.platform)) {
    return reject(
      'UNSUPPORTED_PLATFORM',
      `当前平台 ${input.platform} 未接入桌面输入后端`,
      '桌面输入当前仅在 Windows 与 macOS 交互式桌面可用；请勿假设其他平台会自动降级为可用。',
    );
  }
  if (!input.interactiveUi) {
    return reject(
      'HEADLESS_REFUSED',
      '当前调用没有可交互界面，无法获得用户批准',
      '请在 IDE 窗口内交互执行，或在设置中显式启用电脑操作；无头/子代理会话只允许只读能力探测。',
    );
  }
  if (input.readOnlyMode) {
    return reject(
      'READ_ONLY',
      '当前会话为只读模式，禁止输入注入',
      '只读模式仅允许截图与控件树读取；如需点击或输入，请切换到可写会话模式。',
    );
  }
  const state = input.screenState;
  if (state.secureDesktop === true) {
    return reject(
      'SECURE_DESKTOP',
      '当前处于安全桌面（UAC/登录界面），拒绝输入注入',
      '请先关闭安全桌面并返回普通桌面，再重试。',
    );
  }
  if (state.screenLocked === true) {
    return reject(
      'SCREEN_LOCKED',
      '屏幕已锁定，拒绝输入注入',
      '请先解锁屏幕并保持远程会话连接，再重试。',
    );
  }
  if (state.sessionActive === false || state.sessionId === 0) {
    return reject(
      'UNATTENDED_SESSION',
      '当前为无人值守或非交互式会话，拒绝输入注入',
      '请在本机已登录的交互式桌面执行；无人值守会话只允许只读探测。',
    );
  }
  if (
    state.sessionActive !== true ||
    state.sessionId === null ||
    state.screenLocked !== false ||
    state.secureDesktop !== false
  ) {
    return reject(
      'SCREEN_STATE_UNKNOWN',
      '无法确认当前桌面是否可安全输入',
      '请确认会话已登录且未锁定；读取会话状态失败时不会放行输入。',
    );
  }
  return allow();
}
