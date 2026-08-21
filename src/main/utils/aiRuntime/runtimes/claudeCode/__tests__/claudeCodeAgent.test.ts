/**
 * @jest-environment node
 */
// info ClaudeCodeAgent.streamChat 会话复用状态校验单元测试
// info 覆盖修复：driver 状态与实例状态脱节（如清理过期会话后）时，
// info 复用路径必须回退新建连接，避免 sendToExistingSession 静默挂起导致 SSE 无响应

// info Mock settingsBuilder（避免真实构建会话设置）
jest.mock('../settingsBuilder', () => ({
  buildClaudeCodeSessionSettings: jest.fn(async (s: unknown) => s),
}));

// info Mock queryOptions（避免真实构建 SDK Options）
jest.mock('../queryOptions', () => ({
  createClaudeCodeQueryOptions: jest.fn(() => ({})),
}));

// info Mock ClaudeCodeRuntimeDriver 类，并记录创建的所有实例
jest.mock('../ClaudeCodeRuntimeDriver', () => {
  const instances: Array<Record<string, unknown>> = [];
  const MockDriverClass = jest.fn().mockImplementation(function (opts: unknown) {
    // 显式构造 mock driver 实例，避免 function 内 this 隐式 any（TS2683）
    const self: Record<string, unknown> = {};
    self.opts = opts;
    self.getState = jest.fn(() => 'idle');
    self.updateCallbacks = jest.fn();
    self.redirect = jest.fn(() => false);
    self.send = jest.fn(async () => {});
    self.connect = jest.fn(async () => {});
    self.runQueryLoop = jest.fn(async () => {});
    self.getResumeToken = jest.fn(() => 'resume-token');
    self.disconnect = jest.fn(async () => {});
    self.reconcile = jest.fn(async () => {});
    instances.push(self);
    return self;
  });
  return {
    ClaudeCodeRuntimeDriver: MockDriverClass,
    __mockInstances: instances,
  };
});

// info 从 mock 模块获取 driver 实例列表与类
function getMockDriverApi() {
  const mod = jest.requireMock('../ClaudeCodeRuntimeDriver') as {
    ClaudeCodeRuntimeDriver: jest.Mock;
    __mockInstances: Array<{
      getState: jest.Mock;
      redirect: jest.Mock;
      send: jest.Mock;
      updateCallbacks: jest.Mock;
    }>;
  };
  return mod;
}

import { ClaudeCodeAgent } from '../ClaudeCodeAgent';

// info 便捷类型断言访问私有字段（测试专用）
function exposeAgent(
  agent: ClaudeCodeAgent,
): {
  driver: unknown;
  state: string;
} {
  return agent as unknown as { driver: unknown; state: string };
}

// info 基础 streamChat 参数
function baseParams() {
  return {
    userMessage: '测试消息',
    sessionSettings: {} as never,
    reuseSession: true,
  };
}

describe('ClaudeCodeAgent.streamChat 会话复用状态校验', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    // 清空 driver 实例记录，避免跨用例污染
    getMockDriverApi().__mockInstances.length = 0;
  });

  // info 重新加载模块（保证模块级 sessionPool 干净）
  async function reloadAgent() {
    const mod = await import('../ClaudeCodeAgent');
    return mod.ClaudeCodeAgent;
  }

  it('driver 状态为 disconnected 时回退新建连接（不静默挂起）', async () => {
    const AgentClass = await reloadAgent();
    const { ClaudeCodeRuntimeDriver } = getMockDriverApi();
    const agent = new AgentClass('claude_code_app');
    // 手动创建一个 mock driver 并注入实例（构造器默认 driver 为 null）
    const staleDriver = new ClaudeCodeRuntimeDriver({ sessionId: 'x' });
    staleDriver.getState.mockReturnValue('disconnected');
    exposeAgent(agent).driver = staleDriver;
    exposeAgent(agent).state = 'connected';

    const result = await agent.streamChat(baseParams());

    // 旧 driver 未被复用（未走 redirect 发送路径）
    expect(staleDriver.redirect).not.toHaveBeenCalled();
    // 重建了新的 driver
    expect(getMockDriverApi().ClaudeCodeRuntimeDriver).toHaveBeenCalledTimes(2);
    // 返回流式结果，不会挂起
    expect(result.streamResult).toBeDefined();
    expect(result.sessionId).toBe('claude_code_app');
  });

  it('driver 状态为 streaming 时复用现有会话（走 redirect 发送）', async () => {
    const AgentClass = await reloadAgent();
    const { ClaudeCodeRuntimeDriver } = getMockDriverApi();
    const agent = new AgentClass('claude_code_app');
    const liveDriver = new ClaudeCodeRuntimeDriver({ sessionId: 'x' });
    liveDriver.getState.mockReturnValue('streaming');
    exposeAgent(agent).driver = liveDriver;
    exposeAgent(agent).state = 'connected';

    const result = await agent.streamChat(baseParams());

    // 复用现有会话：更新回调并 redirect 发送
    expect(liveDriver.updateCallbacks).toHaveBeenCalled();
    expect(liveDriver.redirect).toHaveBeenCalled();
    // 未重建 driver
    expect(getMockDriverApi().ClaudeCodeRuntimeDriver).toHaveBeenCalledTimes(1);
    expect(result.streamResult).toBeDefined();
  });

  it('会话池中 driver 状态为 idle 时移除条目并回退新建连接', async () => {
    const AgentClass = await reloadAgent();
    const agent = new AgentClass('claude_code_app');

    // 首次调用（不复用）走完整链路，runDriverLoop 完成后 driver 进入会话池
    const first = agent.streamChat({
      ...baseParams(),
      reuseSession: false,
    });
    // 等待 runDriverLoop 异步完成（driver 写入会话池）
    await new Promise((resolve) => setTimeout(resolve, 30));
    await first;
    const pooled = getMockDriverApi().__mockInstances[0];
    expect(pooled).toBeDefined();

    // 模拟清理过期会话：池中 driver 状态为 idle，实例级引用也被清空
    pooled.getState.mockReturnValue('idle');
    exposeAgent(agent).driver = null;
    exposeAgent(agent).state = 'idle';

    const before = getMockDriverApi().__mockInstances.length;
    const second = await agent.streamChat(baseParams());

    // 回退新建 driver，且失效池条目未被复用
    expect(getMockDriverApi().__mockInstances.length).toBe(before + 1);
    expect(pooled.redirect).not.toHaveBeenCalled();
    expect(second.streamResult).toBeDefined();
  });
});
