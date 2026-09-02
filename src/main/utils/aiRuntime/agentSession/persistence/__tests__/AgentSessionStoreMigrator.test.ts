/**
 * @jest-environment node
 */
// info AgentSessionStoreMigrator 单元测试
// info 覆盖：空存储跳过 / 多会话全量 upsert / 幂等重放（标记后跳过）/ 失败不抛出 / resumeToken 迁移

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { AgentSessionStoreMigrator } from '../AgentSessionStoreMigrator';
import { AgentSessionMessageService } from '../AgentSessionMessageService';
import {
  InMemoryAgentSessionMessageStore,
} from '../AgentSessionMessageService';
import type { AgentSessionMessageEntity } from '../AgentSessionMessageBackend';

// info 迁移标记的内存存储类型
type FlagStore = Map<string, boolean>;

// info 构造旧 JSON 实体
function makeEntity(
  sessionId: string,
  id: string,
  createdAt: number,
): AgentSessionMessageEntity {
  return {
    sessionId,
    topicId: 'topic-1',
    turnId: 'turn-1',
    role: 'assistant',
    content: `content-${id}`,
    createdAt,
  };
}

// info 构造完整依赖（内存实现）
function makeDeps() {
  const service = new AgentSessionMessageService(new InMemoryAgentSessionMessageStore());
  const jsonStore: Record<string, AgentSessionMessageEntity[]> = {};
  const tokenStore = new Map<string, string>();
  const flagStore: FlagStore = new Map();
  const migrator = new AgentSessionStoreMigrator({
    service,
    readJsonStore: () => jsonStore,
    readResumeToken: (sessionId: string) => tokenStore.get(sessionId),
    hasMigrated: (key: string) => flagStore.get(key) ?? false,
    markMigrated: (key: string) => {
      flagStore.set(key, true);
    },
    migrationFlagKey: 'test-migration-flag',
  });
  return { service, jsonStore, tokenStore, flagStore, migrator };
}

describe('AgentSessionStoreMigrator', () => {
  // 测试用例: 空存储直接写标记跳过
  it('空存储跳过', async () => {
    const { service, flagStore, migrator } = makeDeps();

    await migrator.runMigration();

    expect(flagStore.get('test-migration-flag')).toBe(true);
    expect(await service.hasSessionMessages('s1')).toBe(false);
  });

  // 测试用例: 多会话全量 upsert（Entity→Record 映射正确）
  it('多会话全量迁移', async () => {
    const { service, jsonStore, migrator } = makeDeps();
    jsonStore['s1'] = [
      makeEntity('s1', 'm1', 100),
      makeEntity('s1', 'm2', 200),
    ];
    jsonStore['s2'] = [makeEntity('s2', 'm3', 300)];

    await migrator.runMigration();

    const s1 = await service.listSessionMessages('s1');
    // info ID 为迁移器生成的稳定标识（sessionId:turnId:index），顺序按 createdAt 升序
    expect(s1.map((m) => m.id)).toEqual(['s1:turn-1:0', 's1:turn-1:1']);
    expect(s1[0].data.parts).toEqual([{ type: 'text', text: 'content-m1' }]);
    const s2 = await service.listSessionMessages('s2');
    expect(s2).toHaveLength(1);
  });

  // 测试用例: 重复执行幂等（标记后跳过，不重复插入）
  it('幂等重放', async () => {
    const { service, jsonStore, migrator } = makeDeps();
    jsonStore['s1'] = [makeEntity('s1', 'm1', 100)];

    await migrator.runMigration();
    // info 二次执行：标记已写，直接跳过
    await migrator.runMigration();

    const s1 = await service.listSessionMessages('s1');
    expect(s1).toHaveLength(1);
  });

  // 测试用例: resumeToken 迁移到会话最新消息行
  it('resumeToken 迁移', async () => {
    const { service, jsonStore, tokenStore, migrator } = makeDeps();
    jsonStore['s1'] = [
      makeEntity('s1', 'm1', 100),
      makeEntity('s1', 'm2', 200),
    ];
    tokenStore.set('s1', 'tok-1');

    await migrator.runMigration();

    expect(await service.getLastRuntimeResumeToken('s1')).toBe('tok-1');
  });

  // 测试用例: 迁移失败不抛出（单会话失败跳过，不写标记以便下次重试）
  it('失败不抛出', async () => {
    const flagStore: FlagStore = new Map();
    const failingService = {
      saveMessages: () => Promise.reject(new Error('db down')),
      updateLatestMessageToken: () => Promise.resolve(undefined),
      hasSessionMessages: () => Promise.resolve(false),
    };
    const jsonStore: Record<string, AgentSessionMessageEntity[]> = {
      s1: [makeEntity('s1', 'm1', 100)],
    };
    const migrator = new AgentSessionStoreMigrator({
      service: failingService as unknown as AgentSessionMessageService,
      readJsonStore: () => jsonStore,
      readResumeToken: () => undefined,
      hasMigrated: (key: string) => flagStore.get(key) ?? false,
      markMigrated: (key: string) => {
        flagStore.set(key, true);
      },
      migrationFlagKey: 'test-migration-flag',
    });

    // info 不抛出
    await expect(migrator.runMigration()).resolves.toBeUndefined();
    // info 失败不写标记，下次启动重试
    expect(flagStore.get('test-migration-flag')).toBeUndefined();
  });
});
