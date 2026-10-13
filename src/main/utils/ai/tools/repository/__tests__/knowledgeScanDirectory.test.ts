// info 目录扫描 scanDirectory 测试
// info 覆盖：白名单过滤、文件名去重、{total, imported, skipped} 计数与入队
import * as path from 'path';

// info 构造 Dirent 替身
function dirent(name: string, isDir: boolean) {
  return {
    name,
    isDirectory: () => isDir,
    isFile: () => !isDir,
  };
}

jest.mock('fs');
jest.mock('../JobManager', () => ({
  jobManager: { enqueueJob: jest.fn(async () => ({ id: 'job-1' })) },
}));
jest.mock('../ReindexService', () => ({
  reindexItem: jest.fn(),
  reindexBase: jest.fn(),
}));
jest.mock('../../../../nodeServer/store/ai/knowledge', () => ({
  AIKnowledgeStore: {
    getKnowledgeDetail: jest.fn(),
    getItemsByBaseId: jest.fn(),
    createItems: jest.fn(),
    updateItem: jest.fn(),
  },
}));
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import * as fs from 'fs';
import { knowledgeWorkflowService } from '../KnowledgeWorkflowService';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { jobManager } from '../JobManager';

describe('knowledgeWorkflowService.scanDirectory', () => {
  const rootPath = path.join('C:', 'kb');
  const subDir = path.join(rootPath, 'sub');

  const readdirSync = fs.readdirSync as unknown as jest.Mock;
  const existsSync = fs.existsSync as unknown as jest.Mock;
  const getKnowledgeDetail = AIKnowledgeStore.getKnowledgeDetail as jest.Mock;
  const getItemsByBaseId = AIKnowledgeStore.getItemsByBaseId as jest.Mock;
  const createItems = AIKnowledgeStore.createItems as jest.Mock;
  const enqueueJob = jobManager.enqueueJob as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    getKnowledgeDetail.mockResolvedValue({ id: 1, rootPath });
    existsSync.mockReturnValue(true);
    readdirSync.mockImplementation((dir: string) => {
      if (dir === rootPath) {
        return [
          dirent('a.md', false),
          dirent('b.txt', false),
          dirent('ignored.exe', false),
          dirent('sub', true),
        ];
      }
      if (dir === subDir) {
        return [dirent('c.md', false)];
      }
      return [];
    });
    // info 既有项包含 a.md → 应被去重跳过
    getItemsByBaseId.mockResolvedValue([{ id: 'x', path: 'a.md' }]);
    createItems.mockImplementation(async (items: unknown[]) =>
      (items as { path: string }[]).map((it, i) => ({ ...it, id: `n${i}` })),
    );
  });

  it('按白名单过滤、按文件名去重并统计 total/imported/skipped', async () => {
    const result = await knowledgeWorkflowService.scanDirectory(1);

    // info 受支持文件：a.md / b.txt / sub/c.md → 3 个；其中 a.md 去重跳过
    expect(result.total).toBe(3);
    expect(result.skipped).toBe(1);
    expect(result.imported).toBe(2);

    // info 只创建 2 个新项，且逐项入队索引
    expect(createItems).toHaveBeenCalledTimes(1);
    expect(enqueueJob).toHaveBeenCalledTimes(2);

    // info 扫描项就地引用：path 为相对 rootPath 的路径
    const created = createItems.mock.calls[0][0] as { path: string }[];
    const paths = created.map((c) => c.path);
    expect(paths).toContain('b.txt');
    expect(paths).toContain(path.join('sub', 'c.md'));
  });

  it('rootPath 不存在时返回全零', async () => {
    existsSync.mockReturnValue(false);

    const result = await knowledgeWorkflowService.scanDirectory(1);

    expect(result).toEqual({ total: 0, imported: 0, skipped: 0 });
    expect(createItems).not.toHaveBeenCalled();
  });
});
