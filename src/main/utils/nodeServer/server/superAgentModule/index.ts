/**
 * Super Agent 模块管理路由绑定到进程级加载器。
 */
import { getOrCreateSuperAgentService } from '../../../superAgent/SuperAgentServiceRuntime';
import { createSuperAgentModuleHandlers } from './handlers';

// 处理器单例
const handlers = createSuperAgentModuleHandlers(() => getOrCreateSuperAgentService());

// 读取加载器快照
export const superAgentModuleSnapshotHandler = handlers.snapshot;
// 选择并保存模块
export const superAgentModuleSelectHandler = handlers.selectModule;
// 清除模块配置
export const superAgentModuleClearHandler = handlers.clearModule;
// 重新启动已配置模块
export const superAgentModuleStartHandler = handlers.start;
