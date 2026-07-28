// info 知识库工作流处理器单元测试

import { WorkflowJobType, type WorkflowJob, type WorkflowJobHandler, type WorkflowExecutionContext } from '../types';
import { createPrepareRootHandler } from '../handlers/prepareRootHandler';
import { createIndexDocumentsHandler } from '../handlers/indexDocumentsHandler';
import { createCheckFileProcessingHandler } from '../handlers/checkFileProcessingHandler';
import { createDeleteSubtreeHandler } from '../handlers/deleteSubtreeHandler';
import { createReindexSubtreeHandler } from '../handlers/reindexSubtreeHandler';
import { getHandlerFactory } from '../handlers/types';

// info 创建测试执行上下文
function createTestContext(): WorkflowExecutionContext {
  return {
    reportProgress: jest.fn(),
    acquireLock: jest.fn().mockResolvedValue(() => {}),
    log: jest.fn(),
  };
}

// info 创建测试作业
function createTestJob(
  type: WorkflowJobType,
  overrides: Partial<WorkflowJob> = {},
): WorkflowJob {
  return {
    id: 'test-job-1',
    type,
    status: 'running',
    baseId: 'base-1',
    itemId: 'item-1',
    idempotencyKey: 'knowledge:base-1:item-1',
    payload: {},
    progress: 0,
    retryCount: 0,
    maxRetries: 3,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('Workflow Job Handlers', () => {
  // info 所有处理器应在工厂注册表中
  it('should register all handlers in factory registry', () => {
    const types = [
      WorkflowJobType.PREPARE_ROOT,
      WorkflowJobType.INDEX_DOCUMENTS,
      WorkflowJobType.CHECK_FILE_PROCESSING,
      WorkflowJobType.DELETE_SUBTREE,
      WorkflowJobType.REINDEX_SUBTREE,
    ];

    for (const type of types) {
      const factory = getHandlerFactory(type);
      expect(factory).toBeDefined();
      const handler = factory!();
      expect(handler.type).toBe(type);
    }
  });

  describe('PrepareRootHandler', () => {
    let handler: WorkflowJobHandler;

    beforeAll(() => {
      handler = createPrepareRootHandler();
    });

    // info 应返回 completed 状态
    it('should return completed status', async () => {
      const job = createTestJob(WorkflowJobType.PREPARE_ROOT);
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.status).toBe('completed');
    });

    // info 应报告进度
    it('should report progress during execution', async () => {
      const job = createTestJob(WorkflowJobType.PREPARE_ROOT, { payload: { source: '/test' } });
      const context = createTestContext();
      await handler.execute(job, context);
      expect(context.reportProgress).toHaveBeenCalled();
    });

    // info 应获取锁
    it('should acquire lock', async () => {
      const job = createTestJob(WorkflowJobType.PREPARE_ROOT);
      const context = createTestContext();
      await handler.execute(job, context);
      expect(context.acquireLock).toHaveBeenCalledWith('base-1');
    });
  });

  describe('IndexDocumentsHandler', () => {
    let handler: WorkflowJobHandler;

    beforeAll(() => {
      handler = createIndexDocumentsHandler();
    });

    // info 应返回 completed 状态
    it('should return completed status', async () => {
      const job = createTestJob(WorkflowJobType.INDEX_DOCUMENTS);
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.status).toBe('completed');
    });

    // info 应报告进度
    it('should report progress', async () => {
      const job = createTestJob(WorkflowJobType.INDEX_DOCUMENTS);
      const context = createTestContext();
      await handler.execute(job, context);
      expect(context.reportProgress).toHaveBeenCalled();
    });

    // info 应包含 chunks 计数
    it('should include chunk count in result', async () => {
      const job = createTestJob(WorkflowJobType.INDEX_DOCUMENTS);
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.detail).toBeDefined();
      expect(result.detail).toHaveProperty('chunksCount');
      expect(result.detail).toHaveProperty('documentCount');
    });
  });

  describe('CheckFileProcessingHandler', () => {
    let handler: WorkflowJobHandler;

    beforeAll(() => {
      handler = createCheckFileProcessingHandler();
    });

    // info 应返回 completed 状态
    it('should return completed status', async () => {
      const job = createTestJob(WorkflowJobType.CHECK_FILE_PROCESSING, {
        payload: { fileProcessingJobId: 'fp-1', pollRound: 0 },
      });
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.status).toBe('completed');
    });

    // info 应报告进度
    it('should report progress', async () => {
      const job = createTestJob(WorkflowJobType.CHECK_FILE_PROCESSING, {
        payload: { fileProcessingJobId: 'fp-1', pollRound: 0 },
      });
      const context = createTestContext();
      await handler.execute(job, context);
      expect(context.reportProgress).toHaveBeenCalled();
    });
  });

  describe('DeleteSubtreeHandler', () => {
    let handler: WorkflowJobHandler;

    beforeAll(() => {
      handler = createDeleteSubtreeHandler();
    });

    // info 应返回 completed 状态
    it('should return completed status', async () => {
      const job = createTestJob(WorkflowJobType.DELETE_SUBTREE, {
        payload: { rootItemIds: ['item-1', 'item-2'] },
      });
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.status).toBe('completed');
    });

    // info 应包含删除计数
    it('should include deleted count in result', async () => {
      const job = createTestJob(WorkflowJobType.DELETE_SUBTREE, {
        payload: { rootItemIds: ['item-1', 'item-2'] },
      });
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.detail).toBeDefined();
      expect(result.detail).toHaveProperty('deletedCount');
    });
  });

  describe('ReindexSubtreeHandler', () => {
    let handler: WorkflowJobHandler;

    beforeAll(() => {
      handler = createReindexSubtreeHandler();
    });

    // info 应返回 completed 状态
    it('should return completed status', async () => {
      const job = createTestJob(WorkflowJobType.REINDEX_SUBTREE, {
        payload: { rootItemIds: ['item-1'] },
      });
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.status).toBe('completed');
    });

    // info 应包含重新索引计数
    it('should include reindexed count in result', async () => {
      const job = createTestJob(WorkflowJobType.REINDEX_SUBTREE, {
        payload: { rootItemIds: ['item-1', 'item-2'] },
      });
      const context = createTestContext();
      const result = await handler.execute(job, context);
      expect(result.detail).toBeDefined();
      expect(result.detail).toHaveProperty('reindexedCount');
    });
  });
});