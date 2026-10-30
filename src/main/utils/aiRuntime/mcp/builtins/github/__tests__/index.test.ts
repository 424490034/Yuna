// info GitHub CLI 内置 server 工厂测试
// info 覆盖：gh 可用时创建并注册全部工具、gh 缺失时抛引导错误、工具调用走 runGh（mock 探测与执行）

import { createGithubServer } from '../index';

// info mock 探测与执行模块（各用例按需覆写实现）
const mockDetect = jest.fn();
const mockRun = jest.fn();

jest.mock('../cli', () => ({
  detectGhCli: (...args: unknown[]) => mockDetect(...args),
  runGh: (...args: unknown[]) => mockRun(...args),
}));

// info 从 server 实例读取已注册工具名集合
async function listToolNames(): Promise<string[]> {
  const server = await createGithubServer();
  // info McpServer 内部 _registeredTools 保存工具表（SDK 内部结构，测试读取校验注册情况）
  const tools = (server as unknown as { _registeredTools?: Record<string, unknown> })._registeredTools ?? {};
  return Object.keys(tools);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDetect.mockResolvedValue({ available: true, version: 'gh version 2.0' });
  mockRun.mockResolvedValue({ code: 0, stdout: '{}', stderr: '' });
});

describe('createGithubServer', () => {
  it('gh 可用时创建并注册 6 个工具', async () => {
    const names = await listToolNames();
    expect(names).toEqual(
      expect.arrayContaining(['gh_pr_view', 'gh_pr_diff', 'gh_pr_check', 'gh_run_watch', 'gh_search', 'gh_repo_view']),
    );
    expect(names).toHaveLength(6);
  });

  it('六个工具均下发非空描述并含共享段与用途句', async () => {
    const server = await createGithubServer();
    // info McpServer 内部 _registeredTools 保存工具定义（含 description）
    const tools =
      (server as unknown as { _registeredTools?: Record<string, { description?: string }> })
        ._registeredTools ?? {};
    const descriptions = Object.entries(tools).map(([name, tool]) => ({
      name,
      description: tool.description ?? '',
    }));

    expect(descriptions).toHaveLength(6);
    for (const { description } of descriptions) {
      // info 共享段（repo 参数语义）在所有工具描述中下发
      expect(description).toContain('repo');
    }
    expect(tools.gh_pr_view?.description).toContain('pull request');
    expect(tools.gh_pr_diff?.description).toContain('diff');
    expect(tools.gh_pr_check?.description).toContain('CI');
    expect(tools.gh_run_watch?.description).toContain('Actions');
    expect(tools.gh_search?.description).toContain('Search');
    expect(tools.gh_repo_view?.description).toContain('repository overview');
  });

  it('gh 未安装时抛出带引导文案的错误', async () => {
    mockDetect.mockResolvedValue({ available: false, version: '' });
    await expect(createGithubServer()).rejects.toThrow('gh CLI');
    await expect(createGithubServer()).rejects.toThrow('cli.github.com');
  });

  it('gh_pr_view 调用映射为 gh pr view 参数', async () => {
    const server = await createGithubServer();
    // info 经 InMemoryTransport 客户端调用工具，校验端到端参数映射
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const client = new Client({ name: 'test', version: '0.0.1' });
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverT), client.connect(clientT)]);
    const res = await client.callTool({ name: 'gh_pr_view', arguments: { repo: 'a/b', pr: 12 } });
    expect(mockRun).toHaveBeenCalledWith(['pr', 'view', '12', '--repo', 'a/b', '--json', expect.any(String)]);
    // info 成功时无 isError 标记
    expect((res as { isError?: boolean }).isError).toBeUndefined();
    await client.close();
  });

  it('gh 非零退出时工具返回 isError 与 stderr 细节', async () => {
    mockRun.mockResolvedValue({ code: 1, stdout: '', stderr: 'not found\n' });
    const server = await createGithubServer();
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const client = new Client({ name: 'test', version: '0.0.1' });
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverT), client.connect(clientT)]);
    const res = (await client.callTool({ name: 'gh_repo_view', arguments: { repo: 'a/b' } })) as {
      isError?: boolean;
      content?: { text: string }[];
    };
    expect(res.isError).toBe(true);
    expect(res.content?.[0]?.text).toContain('not found');
    await client.close();
  });

  it('gh_pr_diff 携带 maxLines 时按行截断输出', async () => {
    mockRun.mockResolvedValue({ code: 0, stdout: Array.from({ length: 20 }, (_, i) => `L${i + 1}`).join('\n'), stderr: '' });
    const server = await createGithubServer();
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const client = new Client({ name: 'test', version: '0.0.1' });
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverT), client.connect(clientT)]);
    const res = (await client.callTool({
      name: 'gh_pr_diff',
      arguments: { pr: 1, maxLines: 3 },
    })) as { content?: { text: string }[] };
    expect(res.content?.[0]?.text).toContain('L3');
    expect(res.content?.[0]?.text).not.toContain('L4\n');
    await client.close();
  });
});
