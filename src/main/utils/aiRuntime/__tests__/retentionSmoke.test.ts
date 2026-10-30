// info P4-11 保留项最小 smoke：证明保留入口仍可导入且装配未断裂

// info 审批 IPC 依赖以桩替代，避免测试触发主进程 IPC 注册
jest.mock('../../../ipcRenderer/aiToolApproval', () => ({
  setApprovalRegistry: jest.fn(),
}));

// info 非聊天路由依赖的运行时核心以桩替代，仅校验 handler 装配
jest.mock('../core/AiRuntimeCore', () => ({
  getAiRuntimeCore: jest.fn(),
}));

// info 旧工具注册链路会拉起主进程窗口装配，以桩替代并保留内置工具注册校验
jest.mock('../core/tools/registerLegacyTools', () => ({
  registerLegacyTools: jest.fn(),
}));

import { adaptChatStream } from '../core/chatStreamAdapter';
import { filterSkillsByFeature } from '../agents/edge/types';
import { runtimeDriverRegistry } from '../runtimes/registry';
import type { AgentSessionRuntimeDriver } from '../runtimes/types';
import { getToolRegistry, ToolRegistry } from '../core/tools';
import edgeIntentHandler from '../../nodeServer/server/edge/ai/intent';
import bookmarkMetaHandler from '../../nodeServer/server/edge/ai/bookmarkMeta';

// info 构造最小运行时驱动，用于校验注册表读写
function createDriver(): AgentSessionRuntimeDriver {
  return {
    type: 'smoke',
    aliases: ['smoke-alias'],
    createInstance: () => ({
      send: async () => {},
      runQueryLoop: async () => {},
      redirect: () => false,
      reconcile: async () => 'current',
      disconnect: async () => {},
      getContextUsage: async () => null,
      getSupportedCommands: async () => null,
    }),
    buildConnectOptions: async () => ({ options: {} }),
  };
}

describe('保留项最小 smoke', () => {
  // info 流适配器入口保持导出
  it('chatStreamAdapter 导出可用', () => {
    expect(typeof adaptChatStream).toBe('function');
  });

  // info Edge 共享技能过滤入口保持可调用
  it('edge/types 技能过滤可用', () => {
    const skills: Parameters<typeof filterSkillsByFeature>[0] = [];
    expect(filterSkillsByFeature(skills, 'edge')).toEqual([]);
  });

  // info 运行时注册表保持注册、别名查询与列举能力
  it('runtimes/registry 注册与查询可用', () => {
    const driver = createDriver();
    runtimeDriverRegistry.clearForTest();
    runtimeDriverRegistry.register(driver);
    expect(runtimeDriverRegistry.get('smoke')).toBe(driver);
    expect(runtimeDriverRegistry.get('smoke-alias')).toBe(driver);
    expect(runtimeDriverRegistry.list()).toContain(driver);
    runtimeDriverRegistry.clearForTest();
  });

  // info core/tools 保留子集仍能完成内置工具注册
  it('core/tools 保留子集可构建注册表', () => {
    const registry = getToolRegistry();
    expect(registry).toBeInstanceOf(ToolRegistry);
    const entries = registry.getAll();
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.some((entry) => entry.namespace === 'builtin')).toBe(true);
  });

  // info Edge 非聊天路由 handler 保持默认导出
  it('Edge 非聊天路由 handler 可用', () => {
    expect(typeof edgeIntentHandler).toBe('function');
    expect(typeof bookmarkMetaHandler).toBe('function');
  });
});
