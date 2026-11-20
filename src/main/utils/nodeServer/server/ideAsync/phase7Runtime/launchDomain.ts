/**
 * 启动域 — 复用安全启动代理提供受控的 start/stop/list，保留只读状态入口。
 */

import { launchActions } from './launchRuntime';
import type { Phase7DomainDefinition } from './types';

/** 启动域定义 */
export const launchDomain: Phase7DomainDefinition = { actions: launchActions };
