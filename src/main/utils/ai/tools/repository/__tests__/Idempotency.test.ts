// info 幂等性功能测试
// info 测试：幂等性 key 检查、重复调用拦截、过期 key 重新处理

// info mock 外部依赖
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => '/tmp/test-user-data'),
  },
}));

jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs');
  return {
    ...actualFs,
    mkdirSync: jest.fn(),
    writeFileSync: jest.fn(),
    existsSync: jest.fn().mockReturnValue(true),
  };
});

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock AIKnowledgeStore（避免 electron-store 的 ESM 解析问题）
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    checkIdempotency: jest.fn(),
    saveIdempotency: jest.fn(),
    getKnowledgeDetail: jest.fn(),
    createItem: jest.fn(),
    updateItem: jest.fn(),
    getItemById: jest.fn(),
    getChunksByItemId: jest.fn(),
    deleteChunksByItemId: jest.fn(),
    createChunks: jest.fn(),
    getAllChunksByBaseId: jest.fn(),
    getItemsByBaseId: jest.fn(),
  },
}));

// info mock ReindexService（reindexItem 和 reindexBase 被 KnowledgeWorkflowService 调用）
jest.mock('../ReindexService', () => ({
  reindexItem: jest.fn().mockResolvedValue(undefined),
  reindexBase: jest.fn().mockResolvedValue(undefined),
}));

// info mock JobManager
jest.mock('../JobManager', () => ({
  jobManager: {
    enqueueJob: jest.fn().mockResolvedValue(undefined),
  },
}));

import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { knowledgeWorkflowService } from '../KnowledgeWorkflowService';

describe('幂等性功能测试', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 测试 1：相同幂等性 key 重复调用 addItems 时，第二次返回早期结果
  test('相同 key 重复调用 addItems 返回早期结果', async () => {
    // info mock 幂等性检查：第一次返回 false（未处理），第二次返回 true（已处理）
    let callCount = 0;
    (AIKnowledgeStore.checkIdempotency as jest.Mock).mockImplementation(() => {
      callCount++;
      return Promise.resolve(callCount > 1);
    });
    (AIKnowledgeStore.saveIdempotency as jest.Mock).mockResolvedValue(undefined);
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      id: 1,
      name: '测试知识库',
      rootPath: '/tmp/test',
      chunkSize: 1024,
      chunkOverlap: 200,
    });
    (AIKnowledgeStore.createItem as jest.Mock).mockResolvedValue({
      id: 'item-1',
      baseId: 1,
      type: 'note',
      path: 'note_test.md',
      name: '测试笔记',
      source: 'note',
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // info 第一次调用：幂等性检查通过（返回 false），继续执行
    const result1 = await knowledgeWorkflowService.addItems({
      baseId: 1,
      source: 'note',
      name: '测试笔记',
      noteContent: '测试内容',
      idempotencyKey: 'test-key-1',
    });

    // info 第一次调用，幂等性检查未命中，继续执行成功
    expect(result1.success).toBe(true);

    // info 第二次调用相同 key：幂等性检查命中（返回 true），跳过执行
    const result2 = await knowledgeWorkflowService.addItems({
      baseId: 1,
      source: 'note',
      name: '测试笔记',
      noteContent: '测试内容',
      idempotencyKey: 'test-key-1',
    });

    expect(result2.success).toBe(true);
    expect(result2.data).toBeDefined();
    expect(result2.data).toHaveProperty('idempotencyKey', 'test-key-1');
    expect(result2.data).toHaveProperty('message', '操作已处理（幂等性跳过）');
  });

  // info 测试 2：不同幂等性 key 独立处理，互不影响
  test('不同 key 独立处理', async () => {
    // info 用 Set 记录已处理的 key
    const processedKeys = new Set<string>();
    (AIKnowledgeStore.checkIdempotency as jest.Mock).mockImplementation((key: string) => {
      return Promise.resolve(processedKeys.has(key));
    });
    (AIKnowledgeStore.saveIdempotency as jest.Mock).mockImplementation((key: string) => {
      processedKeys.add(key);
      return Promise.resolve();
    });
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      id: 2,
      name: '测试知识库',
      rootPath: '/tmp/test',
      chunkSize: 1024,
      chunkOverlap: 200,
    });
    (AIKnowledgeStore.createItem as jest.Mock).mockResolvedValue({
      id: 'item-2',
      baseId: 2,
      type: 'note',
      path: 'note_test.md',
      name: '笔记A',
      source: 'note',
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // info 第一次使用 key-A 调用
    const resultA = await knowledgeWorkflowService.addItems({
      baseId: 2,
      source: 'note',
      name: '笔记A',
      noteContent: '内容A',
      idempotencyKey: 'key-A',
    });

    // info key-A 的第一次调用：幂等性检查通过，继续执行成功
    expect(resultA.success).toBe(true);

    // info 第二次使用 key-A 调用：应该幂等性跳过
    const resultA2 = await knowledgeWorkflowService.addItems({
      baseId: 2,
      source: 'note',
      name: '笔记A',
      noteContent: '内容A',
      idempotencyKey: 'key-A',
    });

    expect(resultA2.success).toBe(true);
    expect(resultA2.data).toHaveProperty('idempotencyKey', 'key-A');

    // info 使用 key-B 调用：应该正常执行（因为 key-B 未处理过）
    (AIKnowledgeStore.createItem as jest.Mock).mockResolvedValue({
      id: 'item-3',
      baseId: 2,
      type: 'note',
      path: 'note_test.md',
      name: '笔记B',
      source: 'note',
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const resultB = await knowledgeWorkflowService.addItems({
      baseId: 2,
      source: 'note',
      name: '笔记B',
      noteContent: '内容B',
      idempotencyKey: 'key-B',
    });

    // info key-B 是第一次调用，幂等性检查通过，继续执行成功
    expect(resultB.success).toBe(true);
  });

  // info 测试 3：不提供 idempotencyKey 时，所有调用正常执行
  test('不提供 idempotencyKey 时所有调用正常执行', async () => {
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      id: 3,
      name: '测试知识库',
      rootPath: '/tmp/test',
      chunkSize: 1024,
      chunkOverlap: 200,
    });
    (AIKnowledgeStore.createItem as jest.Mock).mockResolvedValue({
      id: 'item-4',
      baseId: 3,
      type: 'note',
      path: 'note_test.md',
      name: '笔记1',
      source: 'note',
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // info 不提供 idempotencyKey，每次都正常执行
    const result1 = await knowledgeWorkflowService.addItems({
      baseId: 3,
      source: 'note',
      name: '笔记1',
      noteContent: '内容1',
    });

    expect(result1.success).toBe(true);

    // info 第二次调用，同样不提供 idempotencyKey，应该正常执行（不会幂等性跳过）
    (AIKnowledgeStore.createItem as jest.Mock).mockResolvedValue({
      id: 'item-5',
      baseId: 3,
      type: 'note',
      path: 'note_test.md',
      name: '笔记2',
      source: 'note',
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const result2 = await knowledgeWorkflowService.addItems({
      baseId: 3,
      source: 'note',
      name: '笔记2',
      noteContent: '内容2',
    });

    expect(result2.success).toBe(true);

    // info 不提供 key 时，不应调用幂等性方法
    expect(AIKnowledgeStore.checkIdempotency).not.toHaveBeenCalled();
    expect(AIKnowledgeStore.saveIdempotency).not.toHaveBeenCalled();
  });

  // info 测试 4：过期 key 允许重新处理
  test('过期 key 允许重新处理', async () => {
    // info 模拟 checkIdempotency 始终返回 false（key 不存在或已过期）
    (AIKnowledgeStore.checkIdempotency as jest.Mock).mockResolvedValue(false);
    (AIKnowledgeStore.saveIdempotency as jest.Mock).mockResolvedValue(undefined);
    (AIKnowledgeStore.getKnowledgeDetail as jest.Mock).mockResolvedValue({
      id: 4,
      name: '测试知识库',
      rootPath: '/tmp/test',
      chunkSize: 1024,
      chunkOverlap: 200,
    });
    (AIKnowledgeStore.createItem as jest.Mock).mockResolvedValue({
      id: 'item-expired-1',
      baseId: 4,
      type: 'note',
      path: 'note_expired.md',
      name: '过期 key 测试',
      source: 'note',
      status: 'preparing',
      chunkCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    // info 使用一个"已过期"的 key 调用
    const result = await knowledgeWorkflowService.addItems({
      baseId: 4,
      source: 'note',
      name: '过期 key 测试',
      noteContent: '过期 key 重新处理的内容',
      idempotencyKey: 'expired-key-1',
    });

    // info 验证调用成功（因为 key 已过期，允许重新处理）
    expect(result.success).toBe(true);
    // info 验证 saveIdempotency 被调用（处理完成后记录新 key）
    expect(AIKnowledgeStore.saveIdempotency).toHaveBeenCalledWith('expired-key-1');
  });
});