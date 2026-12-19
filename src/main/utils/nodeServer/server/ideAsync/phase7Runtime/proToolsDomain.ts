/**
 * 专业工具域 — 只读状态默认全部关闭；写入动作要求显式启用、注册表与允许目录。
 */

import {
  createProToolRegistry,
  type ProToolRegistry,
} from '../../../../aiRuntime/ide/proTools/proToolRegistryCore';
import { proToolsWriteActions } from './proToolsRuntime';
import type {
  Phase7DomainAction,
  Phase7DomainDefinition,
} from './types';

/** 进程内共享的专业工具注册表（惰性创建） */
let registry: ProToolRegistry | null = null;

/** 获取专业工具注册表 */
function getRegistry(): ProToolRegistry {
  if (!registry) {
    registry = createProToolRegistry();
  }
  return registry;
}

/** 读取专业工具状态 */
function readProToolsStatus(): Record<string, unknown> {
  /** 全部工具状态（固定顺序） */
  const tools = getRegistry().listStatuses();
  return {
    domain: 'proTools',
    networkEnabled: false,
    enabledCount: tools.filter((tool) => tool.enabled).length,
    availableCount: tools.filter((tool) => tool.available).length,
    tools,
  };
}

/** 专业工具域动作表（status 与 health 同口径） */
const proToolsActions: Record<string, Phase7DomainAction> = {
  status: readProToolsStatus,
  health: readProToolsStatus,
  ...proToolsWriteActions,
};

/** 专业工具域定义 */
export const proToolsDomain: Phase7DomainDefinition = { actions: proToolsActions };
