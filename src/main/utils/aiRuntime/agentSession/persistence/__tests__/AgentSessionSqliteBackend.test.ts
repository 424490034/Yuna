/**
 * @jest-environment node
 */
// info AgentSessionSqliteBackend 单元测试
// info 覆盖：Entity→Record 映射（content→text part、toolCalls→tool part、usage/semanticTimings→stats）
// info 与 saveMessageWithTimings 委托（status 默认、ID/时间戳生成、失败吞错）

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
  AgentSessionSqliteBackend,
  entityToRecord,
} from '../AgentSessionSqliteBackend';
import type {
  AgentSessionMessageEntity,
} from '../AgentSessionMessageBackend';
import type {
  AgentSessionMessageRecord,
} from '../AgentSessionMessageService';
import {
  AgentSessionMessageService,
  InMemoryAgentSessionMessageStore,
} from '../AgentSessionMessageService';

// info 构造标准 assistant 消息实体
function makeEntity(
  overrides: Partial<AgentSessionMessageEntity> = {},
): AgentSessionMessageEntity {
  return {
    sessionId: 'sess-1',
    topicId: 'topic-1',
    turnId: 'turn-1',
    role: 'assistant',
    content: '回答文本',
    createdAt: 1000,
    ...overrides,
  };
}

describe('entityToRecord 映射', () => {
  // 测试用例: content 映射为 data.parts 的 text part，status 默认 success
  it('content→text part', () => {
    const record = entityToRecord(makeEntity({ content: '你好' }));
    expect(record.data.parts).toEqual([{ type: 'text', text: '你好' }]);
    expect(record.role).toBe('assistant');
    expect(record.status).toBe('success');
    expect(record.createdAt).toBe(1000);
  });

  // 测试用例: toolCalls 映射为 tool parts（content 为空时不生成 text part）
  it('toolCalls→tool parts', () => {
    const record = entityToRecord(
      makeEntity({
        content: '',
        toolCalls: [{ name: 'read_file', input: '{"path":"a.ts"}', result: 'ok' }],
      }),
    );
    expect(record.data.parts).toEqual([
      {
        type: 'tool',
        toolName: 'read_file',
        state: 'output-available',
        input: '{"path":"a.ts"}',
        output: 'ok',
      },
    ]);
  });

  // 测试用例: usage + semanticTimings 映射进 stats（均无时不含 stats 字段）
  it('usage/semanticTimings→stats', () => {
    const withBoth = entityToRecord(
      makeEntity({
        usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
        semanticTimings: { firstTextAt: 1234 },
      }),
    );
    expect(withBoth.stats).toEqual({
      turnId: 'turn-1',
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      timings: { firstTextAt: 1234 },
    });

    const without = entityToRecord(makeEntity({}));
    expect(without.stats).toEqual({ turnId: 'turn-1' });
  });

  // 测试用例: role 直接透传，turnId 映射（cherry 无 turn 列，一期并入 stats.turnId 便于诊断）
  it('turnId 并入 stats', () => {
    const record = entityToRecord(makeEntity({ turnId: 'turn-9' }));
    expect(record.stats?.turnId).toBe('turn-9');
  });
});

describe('AgentSessionSqliteBackend 委托', () => {
  // 测试用例: saveMessage 委托 service（确定性 ID/时间，记录可查回）
  it('saveMessage 委托 service', async () => {
    const service = new AgentSessionMessageService(new InMemoryAgentSessionMessageStore());
    const backend = new AgentSessionSqliteBackend(
      service,
      () => 'id-fixed',
      () => 42,
    );

    await backend.saveMessage(makeEntity({ content: 'hi' }));

    const list = await service.listSessionMessages('sess-1');
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('id-fixed');
    expect(list[0].status).toBe('success');
    expect(list[0].updatedAt).toBe(42);
  });

  // 测试用例: saveMessageWithTimings 将 timings 并入 stats.timings
  it('saveMessageWithTimings 并入 timings', async () => {
    const service = new AgentSessionMessageService(new InMemoryAgentSessionMessageStore());
    const backend = new AgentSessionSqliteBackend(
      service,
      () => 'id-fixed',
      () => 42,
    );

    await backend.saveMessageWithTimings(
      makeEntity({ content: 'hi' }),
      { firstTextAt: 123 },
    );

    const list = await service.listSessionMessages('sess-1');
    expect(list[0].stats).toMatchObject({ timings: { firstTextAt: 123 } });
  });

  // 测试用例: 同 turn 重持久化走 upsert（同 ID merge 不重复插入）
  it('同 ID upsert 不重复', async () => {
    const service = new AgentSessionMessageService(new InMemoryAgentSessionMessageStore());
    const backend = new AgentSessionSqliteBackend(
      service,
      () => 'turn-1',
      () => 42,
    );

    await backend.saveMessage(makeEntity({ turnId: 'turn-1', content: 'v1' }));
    await backend.saveMessage(
      makeEntity({ turnId: 'turn-1', content: 'v2' }),
    );

    const list = await service.listSessionMessages('sess-1');
    expect(list).toHaveLength(1);
    expect(list[0].data.parts[0]).toEqual({ type: 'text', text: 'v2' });
  });

  // 测试用例: 持久化失败不抛出（吞错记日志，不阻塞主流程）
  it('保存失败吞错', async () => {
    const failing = {
      saveMessage: (_r: AgentSessionMessageRecord): Promise<void> =>
        Promise.reject(new Error('db down')),
    };
    const backend = new AgentSessionSqliteBackend(
      failing as unknown as AgentSessionMessageService,
      () => 'id-fixed',
      () => 42,
    );

    await expect(backend.saveMessage(makeEntity())).resolves.toBeUndefined();
  });
});
