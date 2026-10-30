/**
 * @jest-environment node
 */
// info AgentLifecycleManager 单元测试
// info 覆盖：注入工厂创建/缓存/校验失败/销毁重置/热重载/未注册类型

// info mock logger
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 核心重置（避免加载完整运行时）
const mockResetAiRuntimeCore = jest.fn();
jest.mock('../AiRuntimeCore', () => ({
  resetAiRuntimeCore: mockResetAiRuntimeCore,
}));

import {
  AgentLifecycleManager,
  type AgentFactoryRegistry,
  type LifecycleAgent,
} from '../agentLifecycle';

// info 构造最小假 Agent
function makeAgent(overrides: Partial<LifecycleAgent> = {}): LifecycleAgent {
  return {
    getTools: jest.fn(() => [{ name: 'readFile' }]),
    getSystemPrompt: jest.fn(async () => 'system prompt'),
    clearAllSessions: jest.fn(async () => undefined),
    ...overrides,
  };
}

// info 构造覆盖全部类型的工厂表
function makeFactories(): AgentFactoryRegistry {
  return {
    edge: { create: () => makeAgent() },
    wallpaper: { create: () => makeAgent() },
    desktop: { create: () => makeAgent() },
    terminal: { create: () => makeAgent() },
    app: { create: () => makeAgent() },
  };
}

describe('AgentLifecycleManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // 测试用例: 注入工厂创建 Agent，校验工具集与系统提示词并缓存
  it('通过注入工厂创建并缓存 Agent', async () => {
    const agent = makeAgent();
    const manager = new AgentLifecycleManager({
      edge: { create: () => agent },
    });

    const created = await manager.create('edge');
    expect(created).toBe(agent);
    expect(agent.getTools).toHaveBeenCalledTimes(1);
    expect(agent.getSystemPrompt).toHaveBeenCalledTimes(1);
    expect(manager.get('edge')).toBe(agent);
    expect(manager.getInfo('edge')?.status).toBe('ready');

    // info 二次创建命中缓存，不重复调用工厂
    await manager.create('edge');
    expect(manager.getInfo('edge')?.status).toBe('ready');
    expect(manager.get('edge')).toBe(agent);
  });

  // 测试用例: 工具集为空 → 创建失败并记录 error 状态
  it('工具集为空时创建失败', async () => {
    const manager = new AgentLifecycleManager({
      edge: { create: () => makeAgent({ getTools: () => [] }) },
    });

    await expect(manager.create('edge')).rejects.toThrow('工具集为空');
    expect(manager.getInfo('edge')?.status).toBe('error');
    expect(manager.get('edge')).toBeNull();
  });

  // 测试用例: 未注册工厂 → 明确报错
  it('未注册工厂时创建失败', async () => {
    const manager = new AgentLifecycleManager();

    await expect(manager.create('edge')).rejects.toThrow('未注册 Agent 工厂');
    expect(manager.getInfo('edge')?.status).toBe('error');
  });

  // 测试用例: 销毁调用 clearAllSessions 与工厂 reset
  it('销毁时清理会话并重置单例', async () => {
    const agent = makeAgent();
    const reset = jest.fn();
    const manager = new AgentLifecycleManager({
      edge: { create: () => agent, reset },
    });

    await manager.create('edge');
    await manager.destroy('edge');

    expect(agent.clearAllSessions).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(manager.get('edge')).toBeNull();
    expect(manager.getInfo('edge')?.status).toBe('destroyed');
  });

  // 测试用例: 热重载销毁全部并重建全部
  it('热重载重建全部 Agent', async () => {
    const manager = new AgentLifecycleManager(makeFactories());

    await manager.reload();

    expect(mockResetAiRuntimeCore).toHaveBeenCalled();
    expect(manager.listAgents()).toHaveLength(5);
    expect(manager.listAgents().every((info) => info.status === 'ready')).toBe(true);
  });

  // 测试用例: 部分创建失败 → 热重载抛错并汇总失败类型
  it('热重载部分失败时汇总报错', async () => {
    const factories = makeFactories();
    factories.app = { create: () => makeAgent({ getTools: () => [] }) };
    const manager = new AgentLifecycleManager(factories);

    await expect(manager.reload()).rejects.toThrow('app');
    expect(manager.getInfo('app')?.status).toBe('error');
  });
});
