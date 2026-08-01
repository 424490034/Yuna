// info BatchProcessor 批量操作测试
// info 测试批量 CRUD、事务回滚、数据校验

import { MemorySyncStorage } from '../storage';
import {
  BatchProcessor,
  BatchOperationType,
  BatchOperationItem,
} from '../batch';

describe('BatchProcessor', () => {
  // info 每次测试前创建新实例
  let processor: BatchProcessor;
  let storage: MemorySyncStorage<{ value: string }>;

  beforeEach(() => {
    processor = new BatchProcessor();
    storage = new MemorySyncStorage<{ value: string }>();
  });

  describe('executeBatch', () => {
    // info 测试批量创建
    it('应该成功批量创建条目', async () => {
      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.CREATE, id: 'batch-1', data: { value: 'a' } },
        { type: BatchOperationType.CREATE, id: 'batch-2', data: { value: 'b' } },
        { type: BatchOperationType.CREATE, id: 'batch-3', data: { value: 'c' } },
      ];

      const result = await processor.executeBatch(storage, operations);
      expect(result.total).toBe(3);
      expect(result.succeeded).toBe(3);
      expect(result.failed).toBe(0);

      // info 验证数据已创建
      const entry1 = await storage.read('batch-1');
      expect(entry1!.data.value).toBe('a');
      const entry2 = await storage.read('batch-2');
      expect(entry2!.data.value).toBe('b');
      const entry3 = await storage.read('batch-3');
      expect(entry3!.data.value).toBe('c');
    });

    // info 测试批量更新
    it('应该成功批量更新条目', async () => {
      // info 先创建数据
      await storage.create('batch-1', { value: 'old-1' });
      await storage.create('batch-2', { value: 'old-2' });

      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.UPDATE, id: 'batch-1', data: { value: 'new-1' } },
        { type: BatchOperationType.UPDATE, id: 'batch-2', data: { value: 'new-2' } },
      ];

      const result = await processor.executeBatch(storage, operations);
      expect(result.succeeded).toBe(2);

      const entry1 = await storage.read('batch-1');
      expect(entry1!.data.value).toBe('new-1');
      const entry2 = await storage.read('batch-2');
      expect(entry2!.data.value).toBe('new-2');
    });

    // info 测试批量删除
    it('应该成功批量删除条目', async () => {
      await storage.create('batch-1', { value: 'a' });
      await storage.create('batch-2', { value: 'b' });

      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.DELETE, id: 'batch-1' },
        { type: BatchOperationType.DELETE, id: 'batch-2' },
      ];

      const result = await processor.executeBatch(storage, operations);
      expect(result.succeeded).toBe(2);

      expect(await storage.exists('batch-1')).toBe(false);
      expect(await storage.exists('batch-2')).toBe(false);
    });

    // info 测试混合操作
    it('应该支持混合操作类型', async () => {
      await storage.create('mix-1', { value: 'keep' });
      await storage.create('mix-3', { value: 'old' });

      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.CREATE, id: 'mix-2', data: { value: 'new' } },
        { type: BatchOperationType.UPDATE, id: 'mix-3', data: { value: 'updated' } },
        { type: BatchOperationType.DELETE, id: 'mix-1' },
      ];

      const result = await processor.executeBatch(storage, operations);
      expect(result.succeeded).toBe(3);

      expect(await storage.exists('mix-1')).toBe(false);
      expect((await storage.read('mix-2'))!.data.value).toBe('new');
      expect((await storage.read('mix-3'))!.data.value).toBe('updated');
    });

    // info 测试部分失败不中断
    it('部分操作失败时应该继续执行剩余操作', async () => {
      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.CREATE, id: 'bt-1', data: { value: 'a' } },
        // info 缺少 data 的创建操作会失败
        { type: BatchOperationType.CREATE, id: 'bt-2' },
        { type: BatchOperationType.CREATE, id: 'bt-3', data: { value: 'c' } },
      ];

      const result = await processor.executeBatch(storage, operations);
      expect(result.total).toBe(3);
      expect(result.succeeded).toBe(2);
      expect(result.failed).toBe(1);
      expect(result.results[1].success).toBe(false);
    });
  });

  describe('executeBatchTransactional', () => {
    // info 测试事务性批量操作成功
    it('全部成功时应该提交所有操作', async () => {
      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.CREATE, id: 'tx-1', data: { value: 'a' } },
        { type: BatchOperationType.CREATE, id: 'tx-2', data: { value: 'b' } },
      ];

      const result = await processor.executeBatchTransactional(storage, operations);
      expect(result.succeeded).toBe(2);

      expect(await storage.exists('tx-1')).toBe(true);
      expect(await storage.exists('tx-2')).toBe(true);
    });

    // info 测试事务回滚
    it('部分失败时应该回滚所有操作', async () => {
      await storage.create('tx-1', { value: 'original' });

      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.UPDATE, id: 'tx-1', data: { value: 'updated' } },
        // info 缺少 data 的创建操作会失败，导致事务回滚
        { type: BatchOperationType.CREATE, id: 'tx-2' },
      ];

      const result = await processor.executeBatchTransactional(storage, operations);
      expect(result.succeeded).toBe(0);
      expect(result.failed).toBe(2);

      // info 验证 tx-1 已回滚到原始值
      const entry = await storage.read('tx-1');
      expect(entry!.data.value).toBe('original');
    });
  });

  describe('validateBatchOperations', () => {
    // info 测试校验通过
    it('有效操作应该通过校验', () => {
      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.CREATE, id: 'v-1', data: { value: 'a' } },
        { type: BatchOperationType.UPDATE, id: 'v-2', data: { value: 'b' } },
        { type: BatchOperationType.DELETE, id: 'v-3' },
      ];

      const errors = processor.validateBatchOperations(operations);
      expect(errors).toHaveLength(0);
    });

    // info 测试空 ID 校验失败
    it('空 ID 应该校验失败', () => {
      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.CREATE, id: '', data: { value: 'a' } },
      ];

      const errors = processor.validateBatchOperations(operations);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].field).toBe('id');
    });

    // info 测试创建操作缺少 data 校验失败
    it('创建操作缺少 data 应该校验失败', () => {
      const operations: BatchOperationItem<{ value: string }>[] = [
        { type: BatchOperationType.CREATE, id: 'v-1' },
      ];

      const errors = processor.validateBatchOperations(operations);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].field).toBe('data');
    });
  });
});