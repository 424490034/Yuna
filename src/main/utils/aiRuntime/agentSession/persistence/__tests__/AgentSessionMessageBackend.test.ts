/**
 * @jest-environment node
 */
// info AgentSessionMessageBackend resumeToken 持久化单元测试
// info 覆盖断裂点 5.1：验证 resumeToken 跨进程重启持久化

// info 模拟 electron-store（避免真实磁盘 IO，使用内存对象模拟）
// info 通过模块级 storeData 保持数据，模拟进程重启后仍可恢复
const storeData: Record<string, Record<string, unknown>> = {};
const storeDefaults: Record<string, Record<string, unknown>> = {};

jest.mock('electron-store', () => {
  return jest.fn().mockImplementation((options: { name?: string; defaults?: Record<string, unknown> }) => {
    const storeName = options.name ?? 'default-store';
    if (!(storeName in storeData)) {
      storeData[storeName] = {};
    }
    // info 记录 defaults（进程重启后重新实例化时使用）
    storeDefaults[storeName] = options.defaults ?? {};
    return {
      get: <T>(key: string, defaultValue?: T): T => {
        if (key in storeData[storeName]) {
          return storeData[storeName][key] as T;
        }
        return (storeDefaults[storeName][key] ?? defaultValue) as T;
      },
      set: (key: string, value: unknown): void => {
        storeData[storeName][key] = value;
      },
    };
  });
});

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 测试工具：重置 electron-store 内存数据（模拟全新进程）
function resetElectronStoreData(): void {
  for (const key of Object.keys(storeData)) {
    delete storeData[key];
  }
}

// info 初始导入（用于第一阶段测试）
import {
  saveRuntimeResumeToken,
  getLastRuntimeResumeToken,
  clearRuntimeResumeToken,
} from '../AgentSessionMessageBackend';

// info AgentSessionMessageEntity 类型（仅用于测试构造类型标注，不引入运行时依赖）
import type { AgentSessionMessageEntity } from '../AgentSessionMessageBackend';

describe('resumeToken 持久化（断裂点 5.1）', () => {
  beforeEach(() => {
    resetElectronStoreData();
    jest.resetModules();
  });

  afterEach(() => {
    resetElectronStoreData();
    jest.resetModules();
  });

  // info 断裂点 5.1: saveRuntimeResumeToken 写入后 getLastRuntimeResumeToken 能读取
  it('5.1: saveRuntimeResumeToken 写入后可立即读取', async () => {
    const module = await import('../AgentSessionMessageBackend');
    module.saveRuntimeResumeToken('sess-1', 'token-abc');
    expect(module.getLastRuntimeResumeToken('sess-1')).toBe('token-abc');
  });

  // info 断裂点 5.1: clearRuntimeResumeToken 清除后读取返回 undefined
  it('5.1: clearRuntimeResumeToken 清除后读取返回 undefined', async () => {
    const module = await import('../AgentSessionMessageBackend');
    module.saveRuntimeResumeToken('sess-2', 'token-def');
    expect(module.getLastRuntimeResumeToken('sess-2')).toBe('token-def');

    module.clearRuntimeResumeToken('sess-2');
    expect(module.getLastRuntimeResumeToken('sess-2')).toBeUndefined();
  });

  // info 断裂点 5.1: 全新会话读取返回 undefined（无历史 token）
  it('5.1: 全新会话读取返回 undefined', async () => {
    const module = await import('../AgentSessionMessageBackend');
    expect(module.getLastRuntimeResumeToken('never-existed')).toBeUndefined();
  });

  // info 断裂点 5.1 核心断言：进程重启后（模拟）token 仍可恢复
  // info 这是 5.1 的核心修复点：原内存 Map 在进程重启后丢失所有 token
  it('5.1: 进程重启后 token 仍可从持久化存储恢复', async () => {
    // info 第一阶段：写入 token
    const phase1 = await import('../AgentSessionMessageBackend');
    phase1.saveRuntimeResumeToken('sess-restart', 'token-survive');
    expect(phase1.getLastRuntimeResumeToken('sess-restart')).toBe('token-survive');

    // info 第二阶段：模拟进程重启（模块缓存清除 + 单例重建，但不清理 storeData）
    // info 注意：此处不调用 resetElectronStoreData，保留持久化数据
    jest.resetModules();

    const phase2 = await import('../AgentSessionMessageBackend');
    // info 核心断言：进程重启后仍能读取到上一次写入的 token
    expect(phase2.getLastRuntimeResumeToken('sess-restart')).toBe('token-survive');
  });

  // info 断裂点 5.1: 覆盖写入会更新已持久化的 token
  it('5.1: 覆盖写入会更新已持久化的 token', async () => {
    const module = await import('../AgentSessionMessageBackend');
    module.saveRuntimeResumeToken('sess-overwrite', 'token-v1');
    module.saveRuntimeResumeToken('sess-overwrite', 'token-v2');
    expect(module.getLastRuntimeResumeToken('sess-overwrite')).toBe('token-v2');
  });

  // info 断裂点 5.1: 多个会话的 token 互不干扰
  it('5.1: 多个会话的 token 互不干扰', async () => {
    const module = await import('../AgentSessionMessageBackend');
    module.saveRuntimeResumeToken('sess-a', 'token-a');
    module.saveRuntimeResumeToken('sess-b', 'token-b');

    expect(module.getLastRuntimeResumeToken('sess-a')).toBe('token-a');
    expect(module.getLastRuntimeResumeToken('sess-b')).toBe('token-b');

    // info 清除 a 不影响 b
    module.clearRuntimeResumeToken('sess-a');
    expect(module.getLastRuntimeResumeToken('sess-a')).toBeUndefined();
    expect(module.getLastRuntimeResumeToken('sess-b')).toBe('token-b');
  });

  // info 断裂点 5.1: 进程重启后清除操作也生效
  it('5.1: 进程重启后清除操作也生效', async () => {
    // info 第一阶段写入
    const phase1 = await import('../AgentSessionMessageBackend');
    phase1.saveRuntimeResumeToken('sess-clear-restart', 'token-will-clear');

    // info 第二阶段：重启后读取并清除
    jest.resetModules();
    const phase2 = await import('../AgentSessionMessageBackend');
    expect(phase2.getLastRuntimeResumeToken('sess-clear-restart')).toBe('token-will-clear');

    phase2.clearRuntimeResumeToken('sess-clear-restart');
    expect(phase2.getLastRuntimeResumeToken('sess-clear-restart')).toBeUndefined();

    // info 再次重启确认清除已落盘
    jest.resetModules();
    const phase3 = await import('../AgentSessionMessageBackend');
    expect(phase3.getLastRuntimeResumeToken('sess-clear-restart')).toBeUndefined();
  });
});

// info AgentSessionMessageBackend 消息落库单元测试（P0-1：消息真实持久化）
// info 覆盖 saveMessage / saveMessageWithTimings / getSessionMessages / clearSessionMessages
describe('AgentSessionMessageBackend 消息持久化', () => {
  beforeEach(() => {
    resetElectronStoreData();
    jest.resetModules();
  });

  afterEach(() => {
    resetElectronStoreData();
    jest.resetModules();
  });

  // info 基础实体构造（显式标注返回类型，role 保持字面量联合）
  function buildEntity(overrides: Partial<AgentSessionMessageEntity> = {}): AgentSessionMessageEntity {
    return {
      sessionId: 'sess-msg',
      topicId: 'topic-1',
      turnId: 'turn-1',
      role: 'assistant',
      content: 'hello',
      createdAt: 123,
      ...overrides,
    };
  }

  it('saveMessage 后可通过 getSessionMessages 读取', async () => {
    const module = await import('../AgentSessionMessageBackend');
    const backend = new module.AgentSessionMessageBackend();
    await backend.saveMessage(buildEntity());

    const messages = module.getSessionMessages('sess-msg');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      sessionId: 'sess-msg',
      turnId: 'turn-1',
      role: 'assistant',
      content: 'hello',
    });
  });

  it('saveMessage 多次保存按顺序追加', async () => {
    const module = await import('../AgentSessionMessageBackend');
    const backend = new module.AgentSessionMessageBackend();
    await backend.saveMessage(buildEntity({ turnId: 'turn-1' }));
    await backend.saveMessage(buildEntity({ turnId: 'turn-2' }));

    const messages = module.getSessionMessages('sess-msg');
    expect(messages.map((m) => m.turnId)).toEqual(['turn-1', 'turn-2']);
  });

  it('saveMessageWithTimings 会附带语义时间', async () => {
    const module = await import('../AgentSessionMessageBackend');
    const backend = new module.AgentSessionMessageBackend();
    await backend.saveMessageWithTimings(buildEntity(), {
      firstTextAt: 10,
      streamingEndedAt: 20,
    });

    const messages = module.getSessionMessages('sess-msg');
    expect(messages[0]?.semanticTimings).toEqual({
      firstTextAt: 10,
      streamingEndedAt: 20,
    });
  });

  it('进程重启后消息仍可从持久化存储恢复', async () => {
    // info 第一阶段：写入消息
    const phase1 = await import('../AgentSessionMessageBackend');
    const backend = new phase1.AgentSessionMessageBackend();
    await backend.saveMessage(buildEntity({ content: 'persist-me' }));

    // info 第二阶段：模拟进程重启（模块缓存清除 + 单例重建，但不清理 storeData）
    jest.resetModules();
    const phase2 = await import('../AgentSessionMessageBackend');
    const messages = phase2.getSessionMessages('sess-msg');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.content).toBe('persist-me');
  });

  it('clearSessionMessages 清除后读取为空', async () => {
    const module = await import('../AgentSessionMessageBackend');
    const backend = new module.AgentSessionMessageBackend();
    await backend.saveMessage(buildEntity());
    expect(module.getSessionMessages('sess-msg')).toHaveLength(1);

    module.clearSessionMessages('sess-msg');
    expect(module.getSessionMessages('sess-msg')).toHaveLength(0);
  });

  it('不同会话的消息互不干扰', async () => {
    const module = await import('../AgentSessionMessageBackend');
    const backend = new module.AgentSessionMessageBackend();
    await backend.saveMessage(buildEntity({ sessionId: 'sess-a' }));
    await backend.saveMessage(buildEntity({ sessionId: 'sess-b' }));

    expect(module.getSessionMessages('sess-a')).toHaveLength(1);
    expect(module.getSessionMessages('sess-b')).toHaveLength(1);

    module.clearSessionMessages('sess-a');
    expect(module.getSessionMessages('sess-a')).toHaveLength(0);
    expect(module.getSessionMessages('sess-b')).toHaveLength(1);
  });
});

// info 抑制未使用的导入警告（初始导入用于类型推断，实际测试用 dynamic import）
void saveRuntimeResumeToken;
void getLastRuntimeResumeToken;
void clearRuntimeResumeToken;
