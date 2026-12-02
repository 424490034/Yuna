/**
 * @jest-environment node
 */
// info 用户级 MCP 发现与共享启用判定测试
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  aggregateDiscoveredSources,
  isMcpServerEnabled,
  scanUserSourceEntries,
  type DiscoveredSourceServer,
} from '../mcpSourceDiscovery';

// info 创建临时主目录
async function makeHome(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'mcp-user-src-'));
}

// info 写文件
async function write(root: string, relPath: string, raw: string): Promise<void> {
  const abs = path.join(root, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, raw, 'utf-8');
}

describe('scanUserSourceEntries', () => {
  it('扫描 Claude / OpenCode / Codex 用户级配置', async () => {
    const home = await makeHome();
    try {
      await write(home, '.claude.json', JSON.stringify({ mcpServers: { claude: { command: 'node', args: ['a.js'] } } }));
      await write(
        home,
        '.config/opencode/opencode.json',
        JSON.stringify({ mcp: { servers: { oc: { type: 'remote', url: 'https://x.test/mcp' } } } }),
      );
      await write(home, '.codex/config.toml', '[mcp_servers.codex]\ncommand = "npx"\nargs = ["-y", "pkg"]\n');
      const entries = await scanUserSourceEntries(home);
      expect(entries.map((entry) => entry.name)).toEqual(expect.arrayContaining(['claude', 'oc', 'codex']));
      expect(entries.every((entry) => entry.source === 'user')).toBe(true);
    } finally {
      await fs.rm(home, { recursive: true, force: true });
    }
  });
});

describe('isMcpServerEnabled', () => {
  it('禁用名单与 enabled:false 语义', () => {
    expect(isMcpServerEnabled({ name: 'a' }, { disabledServers: ['a'], forcedEnabled: [] })).toBe(false);
    expect(isMcpServerEnabled({ name: 'b', enabled: false }, { disabledServers: [], forcedEnabled: [] })).toBe(false);
    expect(isMcpServerEnabled({ name: 'b', enabled: false }, { disabledServers: [], forcedEnabled: ['b'] })).toBe(true);
    expect(isMcpServerEnabled({ name: 'c' }, { disabledServers: ['c'], forcedEnabled: ['c'] })).toBe(false);
  });
});

describe('aggregateDiscoveredSources 用户级与项目级优先级', () => {
  it('同名时项目级覆盖用户级，用户级条目不进入存活集', async () => {
    const discovered: DiscoveredSourceServer[] = [
      { name: 'shared', transport: 'stdio', command: 'user-cmd', args: [], env: {}, headers: {}, configPath: '.claude.json', source: 'user' },
      { name: 'shared', transport: 'stdio', command: 'proj-cmd', args: [], env: {}, headers: {}, configPath: '.mcp.json', source: 'workspace' },
    ];
    const out = await aggregateDiscoveredSources({
      workspaceRoot: null,
      discovered,
      storedServers: [],
      readUserLists: async () => ({ disabledServers: [], forcedEnabled: [] }),
    });
    expect(out.survivors).toHaveLength(1);
    expect(out.survivors[0].source).toBe('workspace');
    expect(out.survivors[0].command).toBe('proj-cmd');
    expect(out.shadowed.some((item) => item.source === 'user')).toBe(true);
  });
});
