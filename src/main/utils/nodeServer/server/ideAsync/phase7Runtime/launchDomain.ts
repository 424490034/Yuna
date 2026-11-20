/**
 * 启动域 — 只读列举已登记进程；本通道不提供启动入口，避免无线程边界拉起子进程。
 */

import {
  LaunchRegistry,
} from '../../../../aiRuntime/ide/launch/launchRegistryCore';
import type {
  Phase7DomainAction,
  Phase7DomainContext,
  Phase7DomainDefinition,
} from './types';
import { readOptionalString } from './support';

/** 进程内共享的启动注册表（惰性创建，未启动任何进程） */
let registry: LaunchRegistry | null = null;

/** 获取启动注册表 */
function getRegistry(): LaunchRegistry {
  if (!registry) {
    registry = new LaunchRegistry({ providers: [], defaultCwd: process.cwd() });
  }
  return registry;
}

/** 读取启动注册表状态（可按归属过滤） */
function readLaunchStatus(context: Phase7DomainContext): Record<string, unknown> {
  /** 归属过滤条件 */
  const owner = readOptionalString(context.payload, 'owner');
  /** 当前登记的进程快照 */
  const processes = getRegistry().list(owner);
  return { domain: 'launch', activeCount: processes.length, processes };
}

/** 启动域动作表（status 与 health 同源） */
const launchActions: Record<string, Phase7DomainAction> = {
  status: readLaunchStatus,
  health: readLaunchStatus,
};

/** 启动域定义 */
export const launchDomain: Phase7DomainDefinition = { actions: launchActions };
