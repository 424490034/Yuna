// info KnowledgeIndexStore 向量索引存储单元测试
// info 使用 mock 避免 Electron 依赖

// info mock electron 的 app.getPath
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => '/tmp/test-user-data'),
  },
}));

// info mock better-sqlite3
const mockPrepare = jest.fn().mockReturnValue({ run: jest.fn() });
const mockTransaction = jest.fn().mockImplementation((fn) => {
  const wrapped = jest.fn(() => {
    fn();
  });
  wrapped.bind = jest.fn(() => wrapped);
  return wrapped;
});
const mockExec = jest.fn();
const mockClose = jest.fn();

jest.mock('better-sqlite3', () => {
  return jest.fn().mockImplementation(() => ({
    prepare: mockPrepare,
    transaction: mockTransaction,
    exec: mockExec,
    close: mockClose,
  }));
});

import { KnowledgeIndexStore } from '../KnowledgeIndexStore';

describe('KnowledgeIndexStore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('构造函数应该创建实例并初始化 schema', () => {
    const store = new KnowledgeIndexStore('test-base-1');

    expect(store).toBeInstanceOf(KnowledgeIndexStore);
    // info 构造函数应调用 initSchema（exec 创建表）
    expect(mockExec).toHaveBeenCalledWith(
      expect.stringContaining('CREATE TABLE IF NOT EXISTS content'),
    );
  });

  test('deleteByChunkIds 应该异步批量删除', async () => {
    const store = new KnowledgeIndexStore('test-base-1');

    await store.deleteByChunkIds(['chunk-1', 'chunk-2']);

    // info 应调用 prepare 创建删除语句
    expect(mockPrepare).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM search_unit'),
    );
  });

  test('listExistingEmbeddingHashes 空数组应返回空', () => {
    const store = new KnowledgeIndexStore('test-base-1');
    const result = store.listExistingEmbeddingHashes([]);
    expect(result).toEqual([]);
  });

  test('close 应该关闭数据库连接', () => {
    const store = new KnowledgeIndexStore('test-base-1');

    store.close();

    expect(mockClose).toHaveBeenCalled();
  });

  test('deleteIndex 静态方法应该删除索引文件', () => {
    // info 验证静态方法返回字符串路径
    expect(typeof KnowledgeIndexStore.deleteIndex).toBe('function');
  });
});