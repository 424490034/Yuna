import { searchWorkspaceSemantics } from '../workspaceSemanticSearch';

describe('searchWorkspaceSemantics', () => {
  it('枚举文件、切片、嵌入并排序', async () => {
    const result = await searchWorkspaceSemantics(
      { workspaceRoot: 'C:/ws', query: 'needle', limit: 2 },
      {
        listFiles: async () => ['a.ts', 'b.md'],
        readFile: async (file) =>
          file.endsWith('a.ts') ? 'needle line\nalpha' : 'beta',
        embed: async (texts) =>
          texts.map((text) => (text.includes('needle') ? [1, 0] : [0, 1])),
        signal: undefined,
      },
    );
    expect(result.results[0].path).toBe('a.ts');
    expect(result.results[0].line).toBe(1);
  });

  it('无工作区返回空结果并带说明', async () => {
    const result = await searchWorkspaceSemantics(
      { workspaceRoot: undefined, query: 'x', limit: 8 },
      {
        listFiles: async () => [],
        readFile: async () => '',
        embed: async () => [],
      },
    );
    expect(result.results).toEqual([]);
    expect(result.note).toContain('工作区');
  });

  it('取消信号抛出取消错误', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      searchWorkspaceSemantics(
        { workspaceRoot: 'C:/ws', query: 'x', limit: 8 },
        {
          listFiles: async () => ['a.ts'],
          readFile: async () => 'x',
          embed: async () => [[1]],
          signal: controller.signal,
        },
      ),
    ).rejects.toThrow('取消');
  });
});
