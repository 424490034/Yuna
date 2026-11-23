/**
 * workspaceFileListCore 测试：collectFiles 走共享工作区文件索引单源（不再自带全树重扫）。
 */

/** 索引服务 list 调用记录 */
const mockList = jest.fn();

jest.mock('../../../../aiRuntime/ide/chat/workspaceFileIndexSingleton', () => ({
  getWorkspaceFileIndex: () => ({
    list: (...args: unknown[]) => mockList(...args),
  }),
}));

import { MAX_LIST_FILES, collectFiles } from '../workspaceFileListCore';

beforeEach(() => {
  mockList.mockReset();
});

describe('collectFiles 单源枚举', () => {
  it('委托共享索引并映射默认遍历选项', async () => {
    mockList.mockResolvedValueOnce(['a.ts', 'src/b.ts']);
    const out = await collectFiles('/ws');
    expect(out).toEqual(['a.ts', 'src/b.ts']);
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(mockList).toHaveBeenCalledWith(
      '/ws',
      expect.objectContaining({
        includeDotDirs: false,
        maxFiles: MAX_LIST_FILES,
        followLinks: 'never',
        detail: 'minimal',
        order: 'path',
      }),
    );
    const passed = mockList.mock.calls[0]?.[1] as unknown as { ignoreDirs: string[] };
    expect(passed.ignoreDirs).toEqual(expect.arrayContaining(['node_modules', '.git', 'dist']));
  });

  it('自定义上限透传给索引', async () => {
    mockList.mockResolvedValueOnce([]);
    await collectFiles('/ws', 3);
    expect(mockList).toHaveBeenCalledWith('/ws', expect.objectContaining({ maxFiles: 3 }));
  });
});
