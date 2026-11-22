/**
 * 启动域 — 保留既有 start/stop/list，并追加受显式门禁保护的 PTY 终端动作。
 */

import { launchActions } from './launchRuntime';
import { createDefaultLaunchPtyActions } from './launchPtyRuntime';
import type { Phase7DomainDefinition } from './types';

/** 启动域动作表（既有动作保持不变，PTY 动作追加在后） */
const actions: Phase7DomainDefinition['actions'] = {
  ...launchActions,
  ...createDefaultLaunchPtyActions(),
};

/** 启动域定义 */
export const launchDomain: Phase7DomainDefinition = { actions };
