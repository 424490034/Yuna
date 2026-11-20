/**
 * 专业工具域 — 只读列举工具状态，默认全部关闭且从未下载或安装。
 */

import {
  createProToolRegistry,
  type ProToolRegistry,
} from '../../../../aiRuntime/ide/proTools/proToolRegistryCore';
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

/** 专业工具域动作表（status 与 health 同源） */
const proToolsActions: Record<string, Phase7DomainAction> = {
  status: readProToolsStatus,
  health: readProToolsStatus,
};

/** 专业工具域定义 */
export const proToolsDomain: Phase7DomainDefinition = { actions: proToolsActions };
