// info 能力探测：真实读取平台、截图/窗口/AX 权限与锁屏/安全桌面状态
// info 无权限或探测失败时保留真实状态并给出授权提示，绝不伪造为可用

import {
  createWindowsPowerShellRunner,
  parsePowerShellJson,
  type PowerShellRunner,
} from './powershell';
import {
  parseSessionState,
  unknownScreenState,
} from './sessionState';
import {
  SESSION_PROBE_SCRIPT,
  SESSION_PROBE_TIMEOUT_MS,
  type RawSessionProbe,
} from './scripts/session';
import type {
  DesktopCapabilities,
  DesktopControlPolicy,
  DesktopPermissionStatus,
  DesktopPlatform,
  DesktopScreenState,
} from './types';

/** 能力探测选项 */
export interface CapabilityProbeOptions {
  platform?: NodeJS.Platform;
  runner?: PowerShellRunner;
  captureProbe: () => Promise<DesktopPermissionStatus>;
  axProbe: () => Promise<DesktopPermissionStatus>;
  displayCountProbe?: () => Promise<number>;
  now?: () => Date;
}

/** 归一化平台标识 */
function toDesktopPlatform(platform: NodeJS.Platform): DesktopPlatform {
  if (platform === 'win32' || platform === 'darwin' || platform === 'linux') {
    return platform;
  }
  return 'other';
}

/** 去重提示 */
function uniqueHints(hints: string[]): string[] {
  return Array.from(new Set(hints.filter((hint) => hint !== '')));
}

/** 构造控制策略 */
export function createControlPolicy(
  state: DesktopScreenState,
): DesktopControlPolicy {
  const interactiveSession =
    state.sessionActive === true &&
    state.sessionId !== null &&
    state.sessionId > 0 &&
    state.screenLocked !== true;
  const controlAllowed =
    interactiveSession &&
    state.secureDesktop !== true &&
    state.screenLocked !== true;
  let refusalReason: string | null = null;
  if (!interactiveSession) {
    refusalReason =
      '当前为无人值守或非交互式会话：默认拒绝桌面控制，仅允许只读探测。';
  } else if (state.secureDesktop === true) {
    refusalReason =
      '当前处于安全桌面（UAC/登录界面）：拒绝桌面控制，仅允许只读探测。';
  } else if (state.screenLocked === true) {
    refusalReason = '屏幕已锁定：拒绝桌面控制，仅允许只读探测。';
  }
  return {
    approvalKey: 'computer.control',
    defaultDecision: 'always-ask',
    inputActionsImplemented: true,
    interactiveSession,
    controlAllowed,
    refusalReason,
  };
}

/** 不支持平台的原因与提示 */
export interface UnsupportedDetail {
  /** 拒绝原因 */
  reason?: string;
  /** 可操作提示 */
  hint?: string;
}

/** 构造不支持平台的能力结果 */
export function unsupportedCapabilities(
  platform: DesktopPlatform,
  probedAt: string,
  detail: UnsupportedDetail = {},
): DesktopCapabilities {
  return {
    backend: 'unsupported',
    platform,
    capturePermission: 'unsupported',
    windowPermission: 'unsupported',
    axPermission: 'unsupported',
    displayCount: 0,
    screenState: unknownScreenState(),
    controlPolicy: {
      approvalKey: 'computer.control',
      defaultDecision: 'always-ask',
      inputActionsImplemented: false,
      interactiveSession: false,
      controlAllowed: false,
      refusalReason: detail.reason ?? '当前平台未接入桌面后端，默认拒绝桌面控制。',
    },
    hints: [
      detail.hint ??
        `当前平台 ${platform} 未接入桌面后端；相关能力不会降级为可用。`,
    ],
    probedAt,
  };
}

/** 只读平台能力输入 */
export interface ReadOnlyCapabilitiesInput {
  /** 后端种类 */
  backend: 'macos' | 'linux';
  /** 平台标识 */
  platform: DesktopPlatform;
  /** 截图权限 */
  capturePermission: DesktopPermissionStatus;
  /** 窗口读取权限 */
  windowPermission: DesktopPermissionStatus;
  /** 控件树权限 */
  axPermission: DesktopPermissionStatus;
  /** 显示器数量 */
  displayCount: number;
  /** 记忆提示 */
  hints: string[];
  /** 探测时间 */
  now?: Date;
}

/** 构造只读平台能力结果：输入注入未接入，控制默认拒绝 */
export function buildReadOnlyCapabilities(
  input: ReadOnlyCapabilitiesInput,
): DesktopCapabilities {
  return {
    backend: input.backend,
    platform: input.platform,
    capturePermission: input.capturePermission,
    windowPermission: input.windowPermission,
    axPermission: input.axPermission,
    displayCount: input.displayCount,
    screenState: unknownScreenState(),
    controlPolicy: {
      approvalKey: 'computer.control',
      defaultDecision: 'always-ask',
      inputActionsImplemented: false,
      interactiveSession: false,
      controlAllowed: false,
      refusalReason:
        '当前平台仅提供只读桌面探测：输入注入后端未接入，默认拒绝桌面控制。',
    },
    hints: uniqueHints(input.hints),
    probedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** 追加权限提示 */
function appendPermissionHints(
  hints: string[],
  capturePermission: DesktopPermissionStatus,
  axPermission: DesktopPermissionStatus,
  windowPermission: DesktopPermissionStatus,
): void {
  if (capturePermission === 'denied') {
    hints.push(
      '截图权限被拒绝：请解锁屏幕并切换到交互式桌面；远程会话需保持已连接；随后重试。',
    );
  } else if (capturePermission === 'unavailable') {
    hints.push(
      '无法执行 Windows PowerShell 或 GDI 截图，截图能力不可用；请确认 powershell.exe 与系统图形接口正常。',
    );
  }
  if (axPermission === 'denied') {
    hints.push(
      '可访问性读取被拒绝：请以与目标应用相同的权限级别运行（管理员窗口需要管理员权限），并解锁屏幕后重试。',
    );
  } else if (axPermission === 'unavailable') {
    hints.push(
      'UI Automation 组件不可用，无法读取控件树；请确认系统 UI Automation 服务正常。',
    );
  }
  if (windowPermission === 'denied') {
    hints.push(
      '窗口枚举被拒绝：当前会话不是活动的交互式桌面，请切换到本机已登录桌面后重试。',
    );
  }
}

/** 读取会话状态，失败时返回未知状态并追加提示 */
async function safeReadSession(
  runner: PowerShellRunner,
  hints: string[],
): Promise<DesktopScreenState> {
  try {
    const result = await runner.run(
      SESSION_PROBE_SCRIPT,
      SESSION_PROBE_TIMEOUT_MS,
    );
    const raw = parsePowerShellJson<RawSessionProbe>(result);
    return parseSessionState(raw);
  } catch {
    hints.push(
      '无法读取会话与锁屏状态：请确认 powershell.exe 可执行且系统 WTS 服务正常。',
    );
    return unknownScreenState();
  }
}

/** 探测桌面能力 */
export async function probeDesktopCapabilities(
  options: CapabilityProbeOptions,
): Promise<DesktopCapabilities> {
  const platform = toDesktopPlatform(options.platform ?? process.platform);
  const probedAt = (options.now?.() ?? new Date()).toISOString();
  if (platform !== 'win32') {
    // info 各平台能力由对应后端探测；此处只声明本函数不跨平台伪造权限
    return unsupportedCapabilities(platform, probedAt, {
      reason: `当前平台 ${platform} 不由 Windows 探测链处理，请使用对应平台后端。`,
      hint: `当前平台 ${platform} 请通过其平台后端读取能力；未接入的平台会明确拒绝，不会降级为可用。`,
    });
  }

  const runner = options.runner ?? createWindowsPowerShellRunner();
  const hints: string[] = [];
  const [state, displayCount, capturePermission, axPermission] =
    await Promise.all([
      safeReadSession(runner, hints),
      options.displayCountProbe
        ? options.displayCountProbe().catch(() => 0)
        : Promise.resolve(0),
      options.captureProbe().catch(() => 'unavailable' as const),
      options.axProbe().catch(() => 'unavailable' as const),
    ]);

  const windowPermission: DesktopPermissionStatus =
    state.sessionActive === true
      ? 'granted'
      : state.sessionActive === false
        ? 'denied'
        : 'unavailable';
  if (state.screenLocked === true || state.secureDesktop === true) {
    hints.push(
      '屏幕已锁定或处于安全桌面（UAC/登录界面）：请先解锁并返回普通桌面，再执行只读探测。',
    );
  }
  if (state.sessionActive === false) {
    hints.push(
      '当前为无人值守或非交互式会话：默认拒绝桌面控制，仅允许只读探测。',
    );
  }
  if (displayCount === 0) {
    hints.push('未检测到可用显示器：请确认当前会话已连接显示器。');
  }
  appendPermissionHints(
    hints,
    capturePermission,
    axPermission,
    windowPermission,
  );

  return {
    backend: 'windows',
    platform,
    capturePermission,
    windowPermission,
    axPermission,
    displayCount,
    screenState: state,
    controlPolicy: createControlPolicy(state),
    hints: uniqueHints(hints),
    probedAt,
  };
}
