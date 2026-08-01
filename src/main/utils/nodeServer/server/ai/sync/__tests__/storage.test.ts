// info storage 模块测试
// info 测试 MemorySyncStorage 和 FileSyncStorage 的 CRUD/TTL/并发

import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { MemorySyncStorage, FileSyncStorage, createSyncStorage } from '../storage';

// info 模拟 logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 测试数据接口
interface TestData {
  name: string;
  value: number;
}

describe('MemorySyncStorage', () => {
  let storage: MemorySyncStorage<TestData>;

  beforeEach(() => {
    storage = new MemorySyncStorage<TestData>();
  });

  describe('create', () => {
    // info 测试创建条目
    it('应该成功创建条目', async () => {
      const entry = await storage.create('test-1', { name: 'item1', value: 42 });

      expect(entry.id).toBe('test-1');
      expect(entry.data.name).toBe('item1');
      expect(entry.data.value).toBe(42);
      expect(entry.createdAt).toBeGreaterThan(0);
    });

    // info 测试重复创建
    it('重复创建相同 ID 应该抛出错误', async () => {
      await storage.create('test-1', { name: 'item1', value: 42 });

      await expect(
        storage.create('test-1', { name: 'item2', value: 99 }),
      ).rejects.toThrow('条目已存在');
    });

    // info 测试 TTL 创建
    it('应该支持 TTL 设置', async () => {
      const entry = await storage.create('test-ttl', { name: 'ttl', value: 1 }, 1000);

      expect(entry.expiresAt).toBeDefined();
      expect(entry.expiresAt! - entry.createdAt).toBe(1000);
    });
  });

  describe('read', () => {
    // info 测试读取存在的条目
    it('应该读取存在的条目', async () => {
      await storage.create('test-1', { name: 'item1', value: 42 });
      const entry = await storage.read('test-1');

      expect(entry).not.toBeNull();
      expect(entry!.data.name).toBe('item1');
    });

    // info 测试读取不存在的条目
    it('读取不存在的条目应该返回 null', async () => {
      const entry = await storage.read('nonexistent');

      expect(entry).toBeNull();
    });

    // info 测试过期条目
    it('应该自动清理过期条目', async () => {
      // info 创建已过期的条目（TTL = -1ms，立即过期）
      await storage.create('test-expired', { name: 'expired', value: 0 }, 0);
      // info 等待 1ms 确保过期
      await new Promise((resolve) => setTimeout(resolve, 1));

      const entry = await storage.read('test-expired');

      expect(entry).toBeNull();
    });
  });

  describe('update', () => {
    // info 测试更新条目
    it('应该更新存在的条目', async () => {
      await storage.create('test-1', { name: 'item1', value: 42 });
      const updated = await storage.update('test-1', { value: 100 });

      expect(updated).not.toBeNull();
      expect(updated!.data.value).toBe(100);
      expect(updated!.data.name).toBe('item1'); // info 未更新的字段应保留
      expect(updated!.updatedAt).toBeGreaterThanOrEqual(updated!.createdAt);
    });

    // info 测试更新不存在的条目
    it('更新不存在的条目应该返回 null', async () => {
      const result = await storage.update('nonexistent', { value: 100 });

      expect(result).toBeNull();
    });
  });

  describe('delete', () => {
    // info 测试删除条目
    it('应该删除存在的条目', async () => {
      await storage.create('test-1', { name: 'item1', value: 42 });
      const deleted = await storage.delete('test-1');

      expect(deleted).toBe(true);
      expect(await storage.read('test-1')).toBeNull();
    });

    // info 测试删除不存在的条目
    it('删除不存在的条目应该返回 false', async () => {
      const deleted = await storage.delete('nonexistent');

      expect(deleted).toBe(false);
    });
  });

  describe('exists', () => {
    // info 测试条目存在性检查
    it('存在的条目应该返回 true', async () => {
      await storage.create('test-1', { name: 'item1', value: 42 });

      expect(await storage.exists('test-1')).toBe(true);
    });

    // info 测试不存在的条目
    it('不存在的条目应该返回 false', async () => {
      expect(await storage.exists('nonexistent')).toBe(false);
    });
  });

  describe('list', () => {
    // info 测试列出所有条目
    it('应该列出所有条目', async () => {
      await storage.create('test-1', { name: 'a', value: 1 });
      await storage.create('test-2', { name: 'b', value: 2 });
      await storage.create('test-3', { name: 'c', value: 3 });

      const entries = await storage.list();

      expect(entries.length).toBe(3);
    });

    // info 测试排序
    it('应该支持排序', async () => {
      await storage.create('test-1', { name: 'a', value: 1 });
      // info 等待确保时间戳不同
      await new Promise((resolve) => setTimeout(resolve, 2));
      await storage.create('test-2', { name: 'b', value: 2 });

      const entries = await storage.list({
        orderBy: 'createdAt',
        orderDirection: 'asc',
      });

      expect(entries[0].id).toBe('test-1');
      expect(entries[1].id).toBe('test-2');
    });

    // info 测试分页
    it('应该支持分页', async () => {
      for (let i = 1; i <= 5; i++) {
        await storage.create(`test-${i}`, { name: `item${i}`, value: i });
      }

      const entries = await storage.list({ limit: 2, offset: 1 });

      expect(entries.length).toBe(2);
    });
  });

  describe('cleanExpired', () => {
    // info 测试清理过期条目
    it('应该清理过期条目', async () => {
      // info 创建过期条目
      await storage.create('expired-1', { name: 'e1', value: 0 }, 0);
      await storage.create('expired-2', { name: 'e2', value: 0 }, 0);
      // info 创建正常条目
      await storage.create('valid-1', { name: 'v1', value: 100 }, 3600000);

      await new Promise((resolve) => setTimeout(resolve, 1));

      const cleaned = await storage.cleanExpired();

      expect(cleaned).toBe(2);
      expect(await storage.exists('valid-1')).toBe(true);
    });
  });

  describe('count', () => {
    // info 测试计数
    it('应该返回有效条目数量', async () => {
      await storage.create('test-1', { name: 'a', value: 1 });
      await storage.create('test-2', { name: 'b', value: 2 });
      await storage.create('expired', { name: 'e', value: 0 }, 0);

      await new Promise((resolve) => setTimeout(resolve, 1));

      const count = await storage.count();

      expect(count).toBe(2);
    });
  });
});

describe('FileSyncStorage', () => {
  let storage: FileSyncStorage<TestData>;
  let tempDir: string;

  beforeEach(async () => {
    // info 创建临时目录
    tempDir = path.join(
      os.tmpdir(),
      `sync-storage-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    storage = new FileSyncStorage<TestData>(tempDir);
  });

  afterEach(async () => {
    // info 清理临时目录
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  });

  // info 测试创建和读取
  it('应该创建并读取条目', async () => {
    await storage.create('test-1', { name: 'item1', value: 42 });
    const entry = await storage.read('test-1');

    expect(entry).not.toBeNull();
    expect(entry!.data.name).toBe('item1');
    expect(entry!.data.value).toBe(42);
  });

  // info 测试更新
  it('应该更新条目', async () => {
    await storage.create('test-1', { name: 'item1', value: 42 });
    await storage.update('test-1', { value: 100 });

    const entry = await storage.read('test-1');
    expect(entry!.data.value).toBe(100);
  });

  // info 测试删除
  it('应该删除条目', async () => {
    await storage.create('test-1', { name: 'item1', value: 42 });
    await storage.delete('test-1');

    expect(await storage.read('test-1')).toBeNull();
  });

  // info 测试列出
  it('应该列出所有条目', async () => {
    await storage.create('test-1', { name: 'a', value: 1 });
    await storage.create('test-2', { name: 'b', value: 2 });

    const entries = await storage.list();
    expect(entries.length).toBe(2);
  });
});

describe('createSyncStorage', () => {
  // info 测试默认创建内存存储
  it('不传路径时应该创建 MemorySyncStorage', () => {
    const storage = createSyncStorage<TestData>();

    expect(storage).toBeInstanceOf(MemorySyncStorage);
  });

  // info 测试传入路径创建文件存储
  it('传入路径时应该创建 FileSyncStorage', () => {
    const storage = createSyncStorage<TestData>('/tmp/test');

    expect(storage).toBeInstanceOf(FileSyncStorage);
  });
});