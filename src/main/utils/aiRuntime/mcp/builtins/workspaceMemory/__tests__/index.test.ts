/**
 * @jest-environment node
 */
// info WorkspaceMemoryServer 工作区记忆 MCP Server 单元测试
// info 覆盖:memory 工具的 update/append/search 三个 action

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { createWorkspaceMemoryServer } from '../index';

// info McpServer 内部处理器访问桥接(运行时访问 SDK 内部属性用于测试)
interface McpServerInternals {
  server: {
    _requestHandlers: Map<string, (request: unknown) => Promise<unknown>>;
  };
}

// info 获取内部处理器
function getInternals(server: unknown): McpServerInternals {
  return server as unknown as McpServerInternals;
}

// info 调用 memory 工具
async function callMemoryTool(
  server: unknown,
  args: Record<string, unknown>,
): Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }> {
  const internals = getInternals(server);
  const handler = internals.server._requestHandlers.get('tools/call');
  if (!handler) {
    throw new Error('No tools/call handler registered');
  }
  const result = await handler({
    method: 'tools/call',
    params: { name: 'memory', arguments: args },
  });
  return result as { content: Array<{ type: string; text: string }>; isError?: boolean };
}

// info 获取工具列表
async function listTools(server: unknown): Promise<{ tools: Array<{ name: string }> }> {
  const internals = getInternals(server);
  const handler = internals.server._requestHandlers.get('tools/list');
  if (!handler) {
    throw new Error('No tools/list handler registered');
  }
  const result = await handler({ method: 'tools/list', params: {} });
  return result as { tools: Array<{ name: string }> };
}

// info AC-01: server 创建与工具注册
describe('WorkspaceMemoryServer 创建', () => {
  it('创建 server 并注册 memory 工具', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-memory-'));
    try {
      const server = await createWorkspaceMemoryServer(tmpDir);
      const result = await listTools(server);

      expect(result.tools).toHaveLength(1);
      expect(result.tools[0].name).toBe('memory');

      await server.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// info AC-02: update action
describe('memory update action', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-memory-update-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 原子写入 FACT.md
  it('原子写入 memory/FACT.md', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    const result = await callMemoryTool(server, {
      action: 'update',
      content: '# Facts\n\ndurable knowledge here',
    });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain('updated');

    // info 验证文件内容
    const factPath = path.join(tmpDir, 'memory', 'FACT.md');
    expect(fs.existsSync(factPath)).toBe(true);
    const content = fs.readFileSync(factPath, 'utf-8');
    expect(content).toBe('# Facts\n\ndurable knowledge here');

    await server.close();
  });

  // info 测试用例 2: 缺少 content 参数时返回错误
  it('缺少 content 参数时返回错误', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    const result = await callMemoryTool(server, { action: 'update' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('content');

    await server.close();
  });
});

// info AC-03: append action
describe('memory append action', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-memory-append-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 追加 JOURNAL 条目
  it('追加 JOURNAL.jsonl 条目', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    const result = await callMemoryTool(server, {
      action: 'append',
      text: 'completed task A',
      tags: ['task', 'done'],
    });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toContain('Journal entry added');

    // info 验证文件内容
    const journalPath = path.join(tmpDir, 'memory', 'JOURNAL.jsonl');
    expect(fs.existsSync(journalPath)).toBe(true);
    const content = fs.readFileSync(journalPath, 'utf-8');
    const lines = content.trim().split('\n');
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0]);
    expect(entry.text).toBe('completed task A');
    expect(entry.tags).toEqual(['task', 'done']);
    expect(entry.ts).toBeDefined();

    await server.close();
  });

  // info 测试用例 2: 缺少 text 参数时返回错误
  it('缺少 text 参数时返回错误', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    const result = await callMemoryTool(server, { action: 'append' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('text');

    await server.close();
  });

  // info 测试用例 3: 多次追加产生多行
  it('多次追加产生多行 JOURNAL', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    await callMemoryTool(server, { action: 'append', text: 'event 1' });
    await callMemoryTool(server, { action: 'append', text: 'event 2' });

    const journalPath = path.join(tmpDir, 'memory', 'JOURNAL.jsonl');
    const content = fs.readFileSync(journalPath, 'utf-8');
    const lines = content.trim().split('\n');
    expect(lines).toHaveLength(2);

    await server.close();
  });
});

// info AC-04: search action
describe('memory search action', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-memory-search-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 按关键字搜索
  it('按关键字搜索 JOURNAL 条目', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    // info 先追加几条
    await callMemoryTool(server, { action: 'append', text: 'deployed to production', tags: ['deploy'] });
    await callMemoryTool(server, { action: 'append', text: 'fixed bug in auth', tags: ['bug'] });

    // info 搜索 "production"
    const result = await callMemoryTool(server, { action: 'search', query: 'production' });

    expect(result.isError).toBeFalsy();
    const entries = JSON.parse(result.content[0].text);
    expect(entries).toHaveLength(1);
    expect(entries[0].text).toContain('production');

    await server.close();
  });

  // info 测试用例 2: 按标签过滤
  it('按标签过滤 JOURNAL 条目', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    await callMemoryTool(server, { action: 'append', text: 'task A', tags: ['work'] });
    await callMemoryTool(server, { action: 'append', text: 'task B', tags: ['personal'] });

    const result = await callMemoryTool(server, { action: 'search', tag: 'work' });

    const entries = JSON.parse(result.content[0].text);
    expect(entries).toHaveLength(1);
    expect(entries[0].text).toBe('task A');

    await server.close();
  });

  // info 测试用例 3: 无 JOURNAL 文件时返回提示
  it('无 JOURNAL 文件时返回提示', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    const result = await callMemoryTool(server, { action: 'search', query: 'anything' });

    expect(result.content[0].text).toContain('No journal entries found');

    await server.close();
  });

  // info 测试用例 4: 无匹配结果时返回提示
  it('无匹配结果时返回提示', async () => {
    const server = await createWorkspaceMemoryServer(tmpDir);

    await callMemoryTool(server, { action: 'append', text: 'existing entry' });

    const result = await callMemoryTool(server, { action: 'search', query: 'nonexistent' });

    expect(result.content[0].text).toContain('No matching');

    await server.close();
  });
});

// info AC-05: 未知 action
// info action 字段使用 z.enum 校验,非法值在 Zod schema 层被拒绝
// info MCP SDK 返回 isError=true 及校验错误信息,包含 "Invalid" 关键字
describe('memory 未知 action', () => {
  it('未知 action 返回错误', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-memory-unknown-'));
    try {
      const server = await createWorkspaceMemoryServer(tmpDir);

      const result = await callMemoryTool(server, { action: 'unknown' as unknown as 'update' });

      // info Zod schema 校验失败时返回 isError=true
      expect(result.isError).toBe(true);
      // info 校验错误信息包含 "Invalid"(Invalid option / Invalid arguments)
      expect(result.content[0].text).toContain('Invalid');
      // info 错误信息应列出合法的 action 选项
      expect(result.content[0].text).toContain('update');
      expect(result.content[0].text).toContain('append');
      expect(result.content[0].text).toContain('search');

      await server.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
