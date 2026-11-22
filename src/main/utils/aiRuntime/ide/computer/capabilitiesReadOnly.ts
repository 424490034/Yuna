// info 只读平台能力构造：未接入平台与只读平台统一声明真实权限状态
// info 输入注入未接入的平台默认拒绝控制，不伪造可用能力

import { unknownScreenState } from './sessionState';
import type {
  DesktopCapabilities,
  DesktopPermissionStatus,
  DesktopPlatform,
  DesktopSkippedFeature,
} from './types';

/** 去重提示 */
export function uniqueHints(hints: string[]): string[] {
  return Array.from(new Set(hints.filter((hint) => hint !== '')));
}

/** 不支持平台的原因与提示 */
export interface UnsupportedDetail {
  /** 拒绝原因 */
  reason?: string;
  /** 可操作提示 */
  hint?: string;
  /** 明确跳过的能力项 */
  skipped?: DesktopSkippedFeature[];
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
      detail.hint ?? `当前平台 ${platform} 未接入桌面后端；相关能力不会降级为可用。`,
    ],
    skipped: detail.skipped ?? [
      {
        feature: 'desktop',
        reason: detail.reason ?? `当前平台 ${platform} 未接入桌面后端`,
      },
    ],
    probedAt,
  };
}

/** 只读平台能力输入 */
export interface ReadOnlyCapabilitiesInput {
  /** 后端种类 */
  backend: 'macos' | 'linux' | 'wayland';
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
  /** 明确跳过的能力项 */
  skipped?: DesktopSkippedFeature[];
  /** 是否已接入输入注入后端 */
  inputImplemented?: boolean;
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
      inputActionsImplemented: input.inputImplemented === true,
      interactiveSession: false,
      controlAllowed: false,
      refusalReason:
        input.inputImplemented === true
          ? '输入注入已接入，但仍需交互式会话与逐次审批后才能执行。'
          : '当前平台仅提供只读桌面探测：输入注入后端未接入，默认拒绝桌面控制。',
    },
    hints: uniqueHints(input.hints),
    skipped: input.skipped ?? [
      {
        feature: 'input',
        reason: '输入注入后端未接入，仅提供只读桌面探测',
      },
    ],
    probedAt: (input.now ?? new Date()).toISOString(),
  };
}
