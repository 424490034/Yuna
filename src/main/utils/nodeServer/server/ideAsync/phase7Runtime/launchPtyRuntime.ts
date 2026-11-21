/**
 * 启动域 PTY 入口 — 组合会话与只读动作，并维护默认 PTY 宿主服务。
 */

import {
  createTerminalPtyService,
  type TerminalPtyService,
} from '../../../../aiRuntime/ide/launch/terminalPtyServiceCore';
import { PTY_MAX_SESSIONS } from './launchPtyInput';
import { createPtySessionActions } from './launchPtySessionActions';
import { createPtyReadActions } from './launchPtyReadActions';
import {
  DEFAULT_PTY_PROVIDER_SPECS,
  type LaunchPtyDependencies,
} from './launchPtyActionSupport';
import type { Phase7DomainAction } from './types';

export type { LaunchPtyDependencies } from './launchPtyActionSupport';

/** 进程内默认 PTY 宿主服务 */
let defaultPtyService: TerminalPtyService | null = null;

/** 获取默认 PTY 宿主服务 */
function getDefaultPtyService(): TerminalPtyService {
  if (defaultPtyService === null) {
    defaultPtyService = createTerminalPtyService({
      maxSessions: PTY_MAX_SESSIONS,
      specs: DEFAULT_PTY_PROVIDER_SPECS,
    });
  }
  return defaultPtyService;
}

/** 创建 PTY 动作表 */
export function createLaunchPtyActions(
  deps: LaunchPtyDependencies,
): Record<string, Phase7DomainAction> {
  return {
    ...createPtySessionActions(deps),
    ...createPtyReadActions(deps),
  };
}

/** 创建默认 PTY 动作表 */
export function createDefaultLaunchPtyActions(): Record<string, Phase7DomainAction> {
  return createLaunchPtyActions({ getService: getDefaultPtyService });
}
