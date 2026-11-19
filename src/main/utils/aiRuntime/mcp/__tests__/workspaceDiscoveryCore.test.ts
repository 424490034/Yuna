// info 工作区 MCP 配置发现内核测试：结构兼容、非法条目过滤（去重语义已上收 capability 聚合层）
import {
  extractMcpServerMap,
  normalizeMcpServerEntry,
  normalizeMcpServerName,
  parseWorkspaceMcpConfig,
} from '../workspaceDiscoveryCore';

describe('extractMcpServerMap', () => {
  it('支持 mcpServers / servers / mcp.servers 三种承载', () => {
    expect(extractMcpServerMap({ mcpServers: { a: {} } })).toEqual({ a: {} });
    expect(extractMcpServerMap({ servers: { b: {} } })).toEqual({ b: {} });
    expect(extractMcpServerMap({ mcp: { servers: { c: {} } } })).toEqual({ c: {} });
    expect(extractMcpServerMap({ other: 1 })).toEqual({});
    expect(extractMcpServerMap(null)).toEqual({});
  });
});

describe('normalizeMcpServerEntry', () => {
  it('stdio 条目归一命令与参数', () => {
    const out = normalizeMcpServerEntry({
      name: 'fs',
      configPath: '.mcp.json',
      entry: { command: 'npx', args: ['-y', 'server'], env: { TOKEN: 'x' } },
    });
    expect(out).toMatchObject({
      name: 'fs',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'server'],
      env: { TOKEN: 'x' },
      configPath: '.mcp.json',
    });
  });

  it('远程条目按 type 推断传输并保留 url/headers', () => {
    const http = normalizeMcpServerEntry({
      name: 'remote',
      configPath: '.mcp.json',
      entry: { type: 'http', url: 'https://example.test/mcp', headers: { A: 'b' } },
    });
    expect(http).toMatchObject({ transport: 'streamableHttp', baseUrl: 'https://example.test/mcp' });
    const sse = normalizeMcpServerEntry({
      name: 'sse',
      configPath: '.mcp.json',
      entry: { type: 'sse', url: 'https://example.test/sse' },
    });
    expect(sse?.transport).toBe('sse');
  });

  it('缺命令与缺 URL 的条目视为非法', () => {
    expect(normalizeMcpServerEntry({ name: 'bad', configPath: '.mcp.json', entry: {} })).toBeNull();
    expect(
      normalizeMcpServerEntry({ name: 'bad', configPath: '.mcp.json', entry: { type: 'stdio' } }),
    ).toBeNull();
    expect(normalizeMcpServerEntry({ name: '', configPath: '.mcp.json', entry: { command: 'x' } })).toBeNull();
  });
});

describe('parseWorkspaceMcpConfig', () => {
  it('解析 JSON 并过滤非法条目', () => {
    const raw = JSON.stringify({
      mcpServers: {
        ok: { command: 'npx', args: ['a'] },
        broken: {},
      },
    });
    const out = parseWorkspaceMcpConfig({ raw, configPath: '.mcp.json' });
    expect(out.map((item) => item.name)).toEqual(['ok']);
  });

  it('非法 JSON 返回空数组', () => {
    expect(parseWorkspaceMcpConfig({ raw: '{oops', configPath: '.mcp.json' })).toEqual([]);
  });
});

describe('normalizeMcpServerName', () => {
  it('去空白并转小写', () => {
    expect(normalizeMcpServerName('  My-Server ')).toBe('my-server');
  });
});
