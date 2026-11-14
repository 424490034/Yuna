// info 工作区 MCP 配置发现内核测试：结构兼容、非法条目过滤、同名去重与既有配置保护
import {
  extractMcpServerMap,
  mergeDiscoveredMcpServers,
  normalizeMcpServerEntry,
  normalizeMcpServerName,
  parseWorkspaceMcpConfig,
  type DiscoveredMcpServer,
} from '../workspaceDiscoveryCore';

/** 构造发现条目 */
function entry(name: string, configPath = '.mcp.json'): DiscoveredMcpServer {
  return {
    name,
    transport: 'stdio',
    command: 'npx',
    args: [],
    env: {},
    headers: {},
    configPath,
  };
}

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

describe('mergeDiscoveredMcpServers', () => {
  it('与既有配置同名跳过并标注 existing', () => {
    const merged = mergeDiscoveredMcpServers({
      discovered: [entry('Filesystem'), entry('other')],
      existingNames: ['filesystem'],
    });
    expect(merged.accepted.map((item) => item.name)).toEqual(['other']);
    expect(merged.skipped).toEqual([{ name: 'Filesystem', reason: 'existing' }]);
  });

  it('多来源同名先到先得并标注 duplicate', () => {
    const merged = mergeDiscoveredMcpServers({
      discovered: [entry('dup', '.mcp.json'), entry('dup', '.claude/mcp.json')],
      existingNames: [],
    });
    expect(merged.accepted).toHaveLength(1);
    expect(merged.accepted[0]?.configPath).toBe('.mcp.json');
    expect(merged.skipped).toEqual([{ name: 'dup', reason: 'duplicate' }]);
  });
});

describe('normalizeMcpServerName', () => {
  it('去空白并转小写', () => {
    expect(normalizeMcpServerName('  My-Server ')).toBe('my-server');
  });
});
