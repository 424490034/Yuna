/**
 * @jest-environment node
 */
// info AgentSessionMessageService 单元测试
// info 覆盖：ensureTables 幂等 / upsert 幂等与 merge / 线性链顺序 / resumeToken / boot reconcile

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  AgentSessionMessageService,
  InMemoryAgentSessionMessageStore,
  type AgentSessionMessageRecord,
} from '../AgentSessionMessageService';

// info 内存 store 实例（测试用，接口与 Knex store 一致）
let store: InMemoryAgentSessionMessageStore;
let service: AgentSessionMessageService;

// info 标准测试消息
function makeMessage(overrides: Partial<AgentSessionMessageRecord> = {}): AgentSessionMessageRecord {
  return {
    id: 'msg-1',
    sessionId: 'sess-1',
    role: 'user',
    data: { parts: [{ type: 'text', text: 'hello' }] },
    status: 'success',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

beforeEach(() => {
  store = new InMemoryAgentSessionMessageStore();
  service = new AgentSessionMessageService(store);
});

describe('ensureTables', () => {
  // 测试用例: ensureTables 幂等
  it('ensureTables 幂等', async () => {
    await service.ensureTables();
    await service.ensureTables();
    expect(store.tableCreated).toBe(1);
  });
});

describe('saveMessage upsert', () => {
  // 测试用例: 新消息插入
  it('新消息插入', async () => {
    await service.saveMessage(makeMessage());

    const list = await service.listSessionMessages('sess-1');
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('msg-1');
  });

  // 测试用例: 同 id 二次保存走 update merge（保留原 createdAt，刷新 updatedAt，字段覆盖）
  it('同 id 二次保存走 update merge', async () => {
    await service.saveMessage(makeMessage());
    await service.saveMessage(
      makeMessage({
        id: 'msg-1',
        status: 'error',
        runtimeResumeToken: undefined,
        updatedAt: 2000,
      }),
    );

    const list = await service.listSessionMessages('sess-1');
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('error');
    expect(list[0].createdAt).toBe(1000);
    expect(list[0].updatedAt).toBe(2000);
  });

  // 测试用例: saveMessages 批量插入保持传入顺序
  it('saveMessages 批量插入', async () => {
    await service.saveMessages({
      sessionId: 'sess-1',
      messages: [
        makeMessage({ id: 'm1', createdAt: 100 }),
        makeMessage({ id: 'm2', role: 'assistant', createdAt: 200 }),
        makeMessage({ id: 'm3', createdAt: 300 }),
      ],
    });

    const list = await service.listSessionMessages('sess-1');
    expect(list.map((m) => m.id)).toEqual(['m1', 'm2', 'm3']);
  });
});

describe('listSessionMessages', () => {
  // 测试用例: 按 createdAt+id 升序线性链
  it('按 createdAt+id 升序', async () => {
    await service.saveMessage(makeMessage({ id: 'b', createdAt: 200 }));
    await service.saveMessage(makeMessage({ id: 'a', createdAt: 100 }));
    await service.saveMessage(makeMessage({ id: 'c', createdAt: 200 }));

    const list = await service.listSessionMessages('sess-1');
    expect(list.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  // 测试用例: 会话隔离（不串其它会话消息）
  it('会话隔离', async () => {
    await service.saveMessage(makeMessage({ id: 'x', sessionId: 'sess-2' }));
    await service.saveMessage(makeMessage({ id: 'y' }));

    const list = await service.listSessionMessages('sess-1');
    expect(list.map((m) => m.id)).toEqual(['y']);
  });
});

describe('resumeToken', () => {
  // 测试用例: getLastRuntimeResumeToken 取最新非空 token
  it('取最新非空 token', async () => {
    await service.saveMessage(makeMessage({ id: 'm1', createdAt: 100, runtimeResumeToken: 'tok-old' }));
    await service.saveMessage(makeMessage({ id: 'm2', createdAt: 200 }));

    const token = await service.getLastRuntimeResumeToken('sess-1');
    expect(token).toBe('tok-old');
  });

  // 测试用例: 无 token 时返回 null
  it('无 token 返回 null', async () => {
    await service.saveMessage(makeMessage({ id: 'm1', createdAt: 100 }));

    expect(await service.getLastRuntimeResumeToken('sess-1')).toBeNull();
  });

  // 测试用例: updateLatestMessageToken 更新 createdAt 最大行
  it('updateLatestMessageToken 更新最新行', async () => {
    await service.saveMessage(makeMessage({ id: 'm1', createdAt: 100 }));
    await service.saveMessage(makeMessage({ id: 'm2', role: 'assistant', createdAt: 200 }));

    await service.updateLatestMessageToken('sess-1', 'tok-new');

    const list = await service.listSessionMessages('sess-1');
    const latest = list.find((m) => m.id === 'm2');
    expect(latest?.runtimeResumeToken).toBe('tok-new');
    expect(list.find((m) => m.id === 'm1')?.runtimeResumeToken).toBeUndefined();
  });

  // 测试用例: clearRuntimeResumeToken 清空全部 token 后 getLast 为 null
  it('clear 后 getLast 为 null', async () => {
    await service.saveMessage(makeMessage({ id: 'm1', createdAt: 100, runtimeResumeToken: 'tok' }));

    await service.clearRuntimeResumeToken('sess-1');

    expect(await service.getLastRuntimeResumeToken('sess-1')).toBeNull();
  });
});

describe('hasSessionMessages / clearSessionMessages', () => {
  // 测试用例: 空会话 false
  it('空会话 false', async () => {
    expect(await service.hasSessionMessages('sess-1')).toBe(false);
  });

  // 测试用例: 有消息 true，clear 后 false
  it('clear 后 false', async () => {
    await service.saveMessage(makeMessage());

    expect(await service.hasSessionMessages('sess-1')).toBe(true);
    await service.clearSessionMessages('sess-1');
    expect(await service.hasSessionMessages('sess-1')).toBe(false);
  });
});

describe('boot reconcile', () => {
  // 测试用例: findCrashOrphanedAssistantMessages 只返回 pending assistant 行
  it('只返回 pending assistant', async () => {
    await service.saveMessage(makeMessage({ id: 'u1', role: 'user' }));
    await service.saveMessage(makeMessage({ id: 'a1', role: 'assistant', status: 'pending' }));
    await service.saveMessage(makeMessage({ id: 'a2', role: 'assistant', status: 'success' }));
    await service.saveMessage(
      makeMessage({ id: 'a3', role: 'assistant', status: 'error', sessionId: 'sess-2' }),
    );

    const orphaned = await service.findCrashOrphanedAssistantMessages();
    expect(orphaned.map((m) => m.id)).toEqual(['a1']);
  });

  // 测试用例: resolveCrashOrphanedMessages 置 error + 清 token
  it('resolve 置 error 并清 token', async () => {
    await service.saveMessage(
      makeMessage({ id: 'a1', role: 'assistant', status: 'pending', runtimeResumeToken: 'tok' }),
    );

    await service.resolveCrashOrphanedMessages(
      [{ id: 'a1', data: { parts: [{ type: 'text', text: 'failed' }] } }],
      ['sess-1'],
    );

    const list = await service.listSessionMessages('sess-1');
    expect(list[0].status).toBe('error');
    expect(list[0].runtimeResumeToken).toBeUndefined();
  });

  // 测试用例: reconcileCrashOrphaned 编排：查出 pending assistant → 终态化 + 清 token
  it('reconcileCrashOrphaned 编排', async () => {
    await service.saveMessage(
      makeMessage({ id: 'a1', role: 'assistant', status: 'pending', runtimeResumeToken: 'tok' }),
    );
    await service.saveMessage(
      makeMessage({ id: 'a2', role: 'assistant', status: 'success' }),
    );

    const count = await service.reconcileCrashOrphaned();
    expect(count).toBe(1);

    const list = await service.listSessionMessages('sess-1');
    const orphaned = list.find((m) => m.id === 'a1');
    expect(orphaned?.status).toBe('error');
    expect(orphaned?.runtimeResumeToken).toBeUndefined();
    // info success 行不受影响
    expect(list.find((m) => m.id === 'a2')?.status).toBe('success');
  });
});
