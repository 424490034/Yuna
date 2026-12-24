/**
 * Super Agent 模块加载器管理路由处理器。
 */
import {
  SUPER_AGENT_UNAVAILABLE_MESSAGE,
  type SuperAgentModuleSelection,
  type SuperAgentSnapshot,
} from '../../../../../shared/superAgent/contracts';
import type { SuperAgentService } from '../../../superAgent/SuperAgentService';

// 处理器上下文
export interface SuperAgentModuleHandlerContext<T = unknown> {
  requestBody?: { body?: T };
}

// 创建处理器集合
export function createSuperAgentModuleHandlers(
  getService: () => SuperAgentService,
): {
  snapshot: () => Promise<SuperAgentSnapshot>;
  selectModule: (context?: SuperAgentModuleHandlerContext<{ selection?: unknown }>) => Promise<SuperAgentSnapshot>;
  clearModule: () => Promise<SuperAgentSnapshot>;
  start: () => Promise<SuperAgentSnapshot>;
} {
  return {
    async snapshot() {
      return getService().getSnapshot();
    },
    async selectModule(context) {
      const selection = context?.requestBody?.body?.selection;
      if (
        typeof selection !== 'object' ||
        selection === null ||
        Array.isArray(selection) ||
        (selection as Record<string, unknown>).kind !== 'folder' ||
        typeof (selection as Record<string, unknown>).path !== 'string'
      ) {
        throw new Error(SUPER_AGENT_UNAVAILABLE_MESSAGE);
      }
      return getService().selectModule(selection as SuperAgentModuleSelection);
    },
    async clearModule() {
      return getService().clearModule();
    },
    async start() {
      return getService().start();
    },
  };
}
