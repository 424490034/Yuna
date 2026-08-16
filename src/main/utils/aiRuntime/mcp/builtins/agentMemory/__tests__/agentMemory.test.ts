// info AgentMemory MCP Server 集成测试
// info 覆盖 memory update / append / search 三个 action
// info 对标 cherry-studio agentMemory.test.ts

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AgentMemoryServer } from '../index';

// info 测试用 Agent ID
const AGENT_ID = 'test-agent-memory';

// info 辅助函数:调用 memory 工具(通过 _requestHandlers)
async function callTool(
  server: AgentMemoryServer,
  args: Record<string, unknown>,
): Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handlers = (server.mcpServer.server as any)._requestHandlers;
  const callToolHandler = handlers?.get('tools/call');
  if (!callToolHandler) throw new Error('No tools/call handler registered');
  return callToolHandler(
    { method: 'tools/call', params: { name: 'memory', arguments: args } },
    {},
  );
}

// info 辅助函数:列出工具
async function listTools(
  server: AgentMemoryServer,
): Promise<{ tools: Array<{ name: string }> }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handlers = (server.mcpServer.server as any)._requestHandlers;
  const listHandler = handlers?.get('tools/list');
  if (!listHandler) throw new Error('No tools/list handler registered');
  return listHandler({ method: 'tools/list', params: {} }, {});
}

describe('AgentMemoryServer', () => {
  let agentsDataRoot: string;
  let agentDataPath: string;
  let memoryPath: string;

  beforeEach(async () => {
    agentsDataRoot = await mkdtemp(path.join(os.tmpdir(), 'agent-memory-'));
    agentDataPath = path.join(agentsDataRoot, AGENT_ID);
    memoryPath = path.join(agentDataPath, 'memory');
    await mkdir(memoryPath, { recursive: true });
    // info 创建 SOUL.md 和 USER.md(assertAgentDataDirectory 需要)
    await writeFile(path.join(agentDataPath, 'SOUL.md'), '');
    await writeFile(path.join(agentDataPath, 'USER.md'), '');
  });

  afterEach(async () => {
    await rm(agentsDataRoot, { recursive: true, force: true });
  });

  function createServer(): AgentMemoryServer {
    return new AgentMemoryServer(AGENT_ID, agentsDataRoot);
  }

  // ===================== 工具列表 =====================

  it('仅暴露 memory 工具', async () => {
    const result = await listTools(createServer());
    expect(result.tools).toHaveLength(1);
    expect(result.tools[0].name).toBe('memory');
  });

  // ===================== update =====================

  it('原子写入 FACT.md', async () => {
    const result = await callTool(createServer(), {
      action: 'update',
      content: '# Facts\n\nNew knowledge',
    });

    expect(await readFile(path.join(memoryPath, 'FACT.md'), 'utf-8')).toBe(
      '# Facts\n\nNew knowledge',
    );
    // info 验证无残留 .tmp 文件
    const { readdir } = await import('node:fs/promises');
    const files = await readdir(memoryPath);
    expect(files.filter((f) => f.endsWith('.tmp'))).toEqual([]);
    expect(result.content[0].text).toBe('Memory updated.');
  });

  it('缺少 content 应返回错误', async () => {
    await expect(callTool(createServer(), { action: 'update' })).resolves.toMatchObject({
      isError: true,
    });
  });

  // ===================== append + search =====================

  it('追加并搜索 Journal 条目', async () => {
    const server = createServer();
    await callTool(server, {
      action: 'append',
      text: 'Deployed v1.0',
      tags: ['deploy'],
    });
    await callTool(server, {
      action: 'append',
      text: 'Fixed login bug',
      tags: ['bugfix'],
    });
    await callTool(server, {
      action: 'append',
      text: 'Deployed v2.0',
      tags: ['deploy'],
    });

    const result = await callTool(server, { action: 'search', tag: 'deploy' });
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed.map((entry: { text: string }) => entry.text)).toEqual([
      'Deployed v2.0',
      'Deployed v1.0',
    ]);
  });

  it('Journal 不存在时返回稳定消息', async () => {
    const result = await callTool(createServer(), { action: 'search' });
    expect(result.content[0].text).toBe('No journal entries found.');
  });

  it('缺少 append text 应返回错误', async () => {
    await expect(callTool(createServer(), { action: 'append' })).resolves.toMatchObject({
      isError: true,
    });
  });

  it('无匹配搜索结果应返回提示', async () => {
    const server = createServer();
    await callTool(server, { action: 'append', text: 'Hello world' });

    const result = await callTool(server, { action: 'search', query: 'nonexistent' });
    expect(result.content[0].text).toBe('No matching journal entries found.');
  });

  it('限制返回数量', async () => {
    const server = createServer();
    for (let i = 1; i <= 5; i++) {
      await callTool(server, { action: 'append', text: `Entry ${i}` });
    }

    const result = await callTool(server, { action: 'search', limit: 3 });
    const parsed = JSON.parse(result.content[0].text);
    expect(parsed).toHaveLength(3);
    expect(parsed[0].text).toBe('Entry 5');
  });

  // ===================== 错误处理 =====================

  it('Agent 数据目录不存在时返回错误', async () => {
    // info 使用从未创建过的 Agent ID,其数据目录天然不存在
    // info 不依赖 rm 递归删除(部分平台对非空目录删除不可靠)
    const result = await callTool(new AgentMemoryServer('missing-agent', agentsDataRoot), {
      action: 'update',
      content: 'test',
    });
    expect(result).toMatchObject({ isError: true });
  });

  it('未知 action 应返回错误', async () => {
    await expect(
      callTool(createServer(), { action: 'invalid' }),
    ).resolves.toMatchObject({ isError: true });
  });
});