/**
 * @jest-environment node
 */
// info ClaudeCodeWarmQueryManager 单元测试
// info 测试预热查询管理器的池管理、签名匹配、LRU 淘汰、空闲过期清理

import { ClaudeCodeWarmQueryManager, createClaudeCodeWarmQuerySignature, stripWarmQueryOptions } from '../ClaudeCodeWarmQueryManager';
import type { Options } from '@anthropic-ai/claude-agent-sdk';

// info 每次测试前清除 mock 调用记录
beforeEach(() => {
  jest.clearAllMocks();
});

// info 模拟 SDK query 函数
jest.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: jest.fn().mockReturnValue({
    [Symbol.asyncIterator]: jest.fn(),
    return: jest.fn(),
    setPermissionMode: jest.fn(),
    getContextUsage: jest.fn().mockResolvedValue({}),
    supportedCommands: jest.fn().mockResolvedValue([]),
  }),
}), { virtual: true });

// info 模拟 logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 构建最小 SDK Options
function createMinimalOptions(overrides?: Partial<Options>): Options {
  return {
    cwd: '/test/project',
    model: 'claude-sonnet-4-20250514',
    permissionMode: 'plan',
    systemPrompt: 'You are a coding assistant.',
    maxTurns: 10,
    ...overrides,
  } as Options;
}

// info P0-AC01: 预热管理器初始化
describe('ClaudeCodeWarmQueryManager 初始化', () => {
  // info 测试用例 1: 默认配置初始化
  it('使用默认配置初始化', () => {
    const manager = new ClaudeCodeWarmQueryManager();
    expect(manager).toBeInstanceOf(ClaudeCodeWarmQueryManager);
    manager.destroy();
  });

  // info 测试用例 2: 自定义配置初始化
  it('使用自定义配置初始化', () => {
    const manager = new ClaudeCodeWarmQueryManager({
      idleTtlMs: 600_000,
      maxPoolSize: 10,
    });
    expect(manager).toBeInstanceOf(ClaudeCodeWarmQueryManager);
    manager.destroy();
  });

  // info 测试用例 3: 销毁时清理定时器
  it('销毁时清理定时器', () => {
    const manager = new ClaudeCodeWarmQueryManager();
    expect(() => manager.destroy()).not.toThrow();
  });
});

// info P0-AC02: prewarm 预热查询
describe('prewarm 预热查询', () => {
  // info 测试用例 1: 预热新查询
  it('预热新查询返回成功', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();
    const signature = createClaudeCodeWarmQuerySignature(options);

    const result = await manager.prewarm({
      sdkOptionsSignature: signature,
      sdkOptions: options,
    });

    expect(result).toBe(true);
    manager.destroy();
  });

  // info 测试用例 2: 重复预热返回成功（刷新访问时间）
  it('重复预热返回成功', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();
    const signature = createClaudeCodeWarmQuerySignature(options);

    await manager.prewarm({ sdkOptionsSignature: signature, sdkOptions: options });
    const result = await manager.prewarm({ sdkOptionsSignature: signature, sdkOptions: options });

    expect(result).toBe(true);
    manager.destroy();
  });

  // info 测试用例 3: 预热失败返回 false
  it('预热失败返回 false', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    // info 模拟 SDK query 抛出异常
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { query } = require('@anthropic-ai/claude-agent-sdk');
    (query as jest.Mock).mockImplementationOnce(() => {
      throw new Error('SDK connection failed');
    });

    const result = await manager.prewarm({
      sdkOptionsSignature: 'invalid',
      sdkOptions: createMinimalOptions(),
    });

    expect(result).toBe(false);
    manager.destroy();
  });
});

// info P0-AC03: consume 消费预热实例
describe('consume 消费预热实例', () => {
  // info 测试用例 1: 消费匹配的预热实例
  it('消费匹配的预热实例', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();
    const signature = createClaudeCodeWarmQuerySignature(options);

    await manager.prewarm({ sdkOptionsSignature: signature, sdkOptions: options });
    const instance = manager.consume(signature);

    expect(instance).not.toBeNull();
    manager.destroy();
  });

  // info 测试用例 2: 消费不存在的签名返回 null
  it('消费不存在的签名返回 null', () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const instance = manager.consume('non_existent_signature');
    expect(instance).toBeNull();
    manager.destroy();
  });

  // info 测试用例 3: 消费后实例从池中移除
  it('消费后实例从池中移除', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();
    const signature = createClaudeCodeWarmQuerySignature(options);

    await manager.prewarm({ sdkOptionsSignature: signature, sdkOptions: options });
    manager.consume(signature);
    const instance = manager.consume(signature);

    expect(instance).toBeNull(); // 第二次消费应返回 null
    manager.destroy();
  });
});

// info P0-AC04: 签名函数
describe('createClaudeCodeWarmQuerySignature 签名', () => {
  // info 测试用例 1: 相同 options 生成相同签名
  it('相同 options 生成相同签名', () => {
    const options1 = createMinimalOptions();
    const options2 = createMinimalOptions();
    expect(createClaudeCodeWarmQuerySignature(options1)).toBe(createClaudeCodeWarmQuerySignature(options2));
  });

  // info 测试用例 2: 不同 options 生成不同签名
  it('不同 options 生成不同签名', () => {
    const options1 = createMinimalOptions({ model: 'claude-sonnet-4' });
    const options2 = createMinimalOptions({ model: 'claude-haiku-4' });
    expect(createClaudeCodeWarmQuerySignature(options1)).not.toBe(createClaudeCodeWarmQuerySignature(options2));
  });

  // info 测试用例 3: 签名包含 credentialsFingerprint
  it('签名包含 credentialsFingerprint', () => {
    const options = createMinimalOptions();
    const sig1 = createClaudeCodeWarmQuerySignature(options);
    const sig2 = createClaudeCodeWarmQuerySignature(options, 'fingerprint-123');
    expect(sig1).not.toBe(sig2);
  });
});

// info P0-AC05: stripWarmQueryOptions 剥离不可序列化字段
describe('stripWarmQueryOptions 剥离字段', () => {
  // info 测试用例 1: 剥离 canUseTool / hooks / abortController
  it('剥离 canUseTool / hooks / abortController', () => {
    const options = createMinimalOptions({
      canUseTool: (() => Promise.resolve({ behavior: 'allow' } as never)) as never,
      hooks: { PreToolUse: [() => undefined] } as never,
      abortController: new AbortController(),
    });
    const stripped = stripWarmQueryOptions(options);
    expect((stripped as Record<string, unknown>).canUseTool).toBeUndefined();
    expect((stripped as Record<string, unknown>).hooks).toBeUndefined();
    expect((stripped as Record<string, unknown>).abortController).toBeUndefined();
  });
});

// info P0-AC06: getPoolSize / getStats 池状态
describe('getPoolSize / getStats 池状态', () => {
  // info 测试用例 1: 初始池大小为 0
  it('初始池大小为 0', () => {
    const manager = new ClaudeCodeWarmQueryManager();
    expect(manager.getPoolSize()).toBe(0);
    manager.destroy();
  });

  // info 测试用例 2: 预热后池大小增加
  it('预热后池大小增加', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();
    const signature = createClaudeCodeWarmQuerySignature(options);

    await manager.prewarm({ sdkOptionsSignature: signature, sdkOptions: options });
    expect(manager.getPoolSize()).toBe(1);
    manager.destroy();
  });

  // info 测试用例 3: getStats 返回池统计信息
  it('getStats 返回池统计信息', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();
    const signature = createClaudeCodeWarmQuerySignature(options);

    await manager.prewarm({ sdkOptionsSignature: signature, sdkOptions: options });
    const stats = manager.getStats();
    expect(stats).toHaveProperty('poolSize');
    expect(stats).toHaveProperty('maxPoolSize');
    expect(stats.poolSize).toBe(1);
    expect(stats.maxPoolSize).toBe(5);
    manager.destroy();
  });
});

// info P0-AC07: prewarmAgentSession 按会话 ID 预热
describe('prewarmAgentSession 按会话 ID 预热', () => {
  // info 测试用例 1: 按会话 ID 预热
  it('按会话 ID 预热', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();

    const result = await manager.prewarmAgentSession('session-1', options);
    expect(result).toBe(true);
    manager.destroy();
  });

  // info 测试用例 2: 获取会话预热 ID 列表
  it('获取会话预热 ID 列表', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();

    await manager.prewarmAgentSession('session-1', options);
    const ids = manager.getWarmAgentSessionIds();
    expect(Array.isArray(ids)).toBe(true);
    manager.destroy();
  });

  // info 测试用例 3: 关闭会话预热
  it('关闭会话预热', async () => {
    const manager = new ClaudeCodeWarmQueryManager();
    const options = createMinimalOptions();

    await manager.prewarmAgentSession('session-1', options);
    manager.closeAgentSessionWarm('session-1');
    const ids = manager.getWarmAgentSessionIds();
    expect(ids).not.toContain('session-1');
    manager.destroy();
  });
});