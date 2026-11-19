/**
 * @jest-environment node
 */
// info mcpSourceDiscovery 单测：五源直连发现（不落库）+ 名单语义 + 装配面决策 + 待确认数据面
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  aggregateDiscoveredSources,
  buildPendingConfirmationEntry,
  listWorkspaceSourceFiles,
  resolveAssemblyDecision,
  resolveSourceNameLists,
  scanWorkspaceSourceEntries,
  type DiscoveredSourceServer,
} from '../mcpSourceDiscovery';
import { normalizeMcpServerName } from '../workspaceDiscoveryCore';

/** 创建临时工作区目录 */
async function makeRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'mcp-src-disc-'));
}

/** 写工作区配置文件 */
async function writeConfig(root: string, relPath: string, raw: string): Promise<void> {
  const abs = path.join(root, relPath);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, raw, 'utf-8');
}

describe('listWorkspaceSourceFiles / scanWorkspaceSourceEntries', () => {
  it('仅列举存在的配置文件（按优先级序）', async () => {
    const root = await makeRoot();
    try {
      await writeConfig(root, '.mcp.json', '{"mcpServers":{"a":{"command":"cmd-a"}}}');
      await writeConfig(root, '.cursor/mcp.json', '{"servers":{"b":{"command":"cmd-b"}}}');
      const files = await listWorkspaceSourceFiles(root);
      expect(files).toEqual(['.mcp.json', '.cursor/mcp.json']);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('扫描产出来源留痕条目（configPath 绑定）且损坏文件静默跳过', async () => {
    const root = await makeRoot();
    try {
      await writeConfig(root, '.mcp.json', '{"mcpServers":{"a":{"command":"cmd-a","args":["x"]}}}');
      await writeConfig(root, '.vscode/mcp.json', '{broken json');
      const entries = await scanWorkspaceSourceEntries(root);
      expect(entries).toHaveLength(1);
      expect(entries[0].name).toBe('a');
      expect(entries[0].configPath).toBe('.mcp.json');
      expect(entries[0].source).toBe('workspace');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('resolveSourceNameLists（名单语义）', () => {
  const entries: DiscoveredSourceServer[] = [
    { name: 'alpha', transport: 'stdio', args: [], env: {}, headers: {}, configPath: '.mcp.json', source: 'workspace' },
    { name: 'beta', transport: 'stdio', args: [], env: {}, headers: {}, configPath: '.mcp.json', source: 'workspace' },
    {
      name: 'gamma',
      transport: 'streamableHttp',
      args: [],
      env: {},
      headers: {},
      baseUrl: 'http://x',
      configPath: '.claude/mcp.json',
      source: 'workspace',
      enabled: false,
    },
  ];

  it('suppress 名单化：disabledServers 命中即抑制；enabled:false 且不在 forcedEnabled 同抑制', () => {
    const out = resolveSourceNameLists(entries, {
      disabledServers: [' alpha'],
      forcedEnabled: [],
    });
    expect(out.suppressed.has(normalizeMcpServerName('alpha'))).toBe(true);
    // info enabled:false（源配置声明禁用）→ gamma 抑制
    expect(out.suppressed.has('gamma')).toBe(true);
    expect(out.eligible.map((e) => e.name)).toEqual(['beta']);
  });

  it('forcedEnabled 名单覆盖 enabled:false（allowlist 优先）', () => {
    const out = resolveSourceNameLists(entries, { disabledServers: [], forcedEnabled: ['gamma'] });
    expect(out.suppressed.has('gamma')).toBe(false);
    // info 名单为空组时 alpha 不再被抑制（按名单逐次解析）
    expect(out.eligible.map((e) => e.name)).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('损坏名单形态降级为空（不抛出）', () => {
    const out = resolveSourceNameLists(entries, {
      disabledServers: 'not-an-array' as unknown as readonly string[],
      forcedEnabled: 42 as unknown as readonly string[],
    });
    // info 非数组名单降级空集 → 全部 eligible（enabled:false 条目仍抑制）
    expect(out.suppressed.size).toBe(1);
    expect(out.eligible).toHaveLength(2);
  });
});

describe('aggregateDiscoveredSources（发现制聚合）', () => {
  it('与已保存配置聚合：同名 key 命中工作区条目 shadow（不落库直连面）', async () => {
    const stored = [
      {
        id: 'srv-1',
        name: 'alpha',
        transport: 'stdio' as const,
        command: 'stored-alpha-cmd',
        args: [] as string[],
        env: {} as Record<string, string>,
        headers: {} as Record<string, string>,
      },
    ];
    const discovered: DiscoveredSourceServer[] = [
      { name: 'alpha', transport: 'stdio', args: [], env: {}, headers: {}, configPath: '.mcp.json', source: 'workspace' },
      { name: 'fresh', transport: 'stdio', args: [], env: {}, headers: {}, configPath: '.mcp.json', source: 'workspace' },
    ];
    const out = await aggregateDiscoveredSources({
      workspaceRoot: null,
      discovered,
      storedServers: stored,
      readUserLists: async () => ({ disabledServers: [], forcedEnabled: [] }),
    });
    // info alpha 同名命中已保存配置 → shadow；fresh 同名/等价均未命中 → 存活
    expect(out.survivors.map((s) => s.name)).toEqual(['fresh']);
    expect(out.shadowed.map((s) => s.name)).toEqual(['alpha']);
    // info shadow 留痕 1 条 + fresh 未信任 stdio pending 留痕 1 条
    expect(out.warnings).toHaveLength(2);
    expect(out.pendingConfirmations.map((p) => p.name)).toEqual(['fresh']);
  });

  it('scope 关闭（includeProjectConfig=false）时项目源整源剔除（先于去重）', async () => {
    const out = await aggregateDiscoveredSources({
      workspaceRoot: null,
      discovered: [
        { name: 'p', transport: 'stdio', args: [], env: {}, headers: {}, configPath: '.mcp.json', source: 'workspace' },
      ],
      storedServers: [],
      includeProjectConfig: false,
      readUserLists: async () => ({ disabledServers: [], forcedEnabled: [] }),
    });
    expect(out.survivors).toHaveLength(0);
    expect(out.shadowed).toHaveLength(0);
  });

  it('未信任 stdio 产生 warning 不静默（R1 口径）', async () => {
    const out = await aggregateDiscoveredSources({
      workspaceRoot: null,
      discovered: [
        { name: 't', transport: 'stdio', args: [], env: {}, headers: {}, configPath: '.mcp.json', source: 'workspace' },
      ],
      storedServers: [],
      readUserLists: async () => ({ disabledServers: [], forcedEnabled: [] }),
    });
    // info stdio 直连条目默认未信任 → 待确认 warning
    expect(out.warnings.some((w) => w.includes('t') && w.includes('信任'))).toBe(true);
    expect(out.pendingConfirmations.map((p) => p.name)).toEqual(['t']);
  });
});

describe('resolveAssemblyDecision（装配面决策）', () => {
  it('未信任 stdio → skip 但必须携带 pending 理由（不静默）', () => {
    const d = resolveAssemblyDecision({ transport: 'stdio', isTrusted: false }, '.mcp.json');
    expect(d.action).toBe('skip-pending-trust');
    expect(d.warning).toContain('信任');
  });

  it('受信任/远程条目 → mount', () => {
    expect(resolveAssemblyDecision({ transport: 'stdio', isTrusted: true }, '.mcp.json').action).toBe('mount');
    expect(resolveAssemblyDecision({ transport: 'streamableHttp', isTrusted: false }, '.mcp.json').action).toBe('mount');
  });

  it('scope 关闭时项目源 skip（附 warning）', () => {
    const d = resolveAssemblyDecision({ transport: 'stdio', isTrusted: true }, '.mcp.json', {
      includeProjectConfig: false,
    });
    expect(d.action).toBe('skip-scope');
    expect(d.warning).toContain('项目源');
  });
});

describe('buildPendingConfirmationEntry（待确认数据面）', () => {
  it('产出待确认条目（信任门 UI 数据契约）：server 事实 + 来源文件 + 状态', () => {
    const entry = buildPendingConfirmationEntry(
      { name: 't', transport: 'stdio', configPath: '.mcp.json' },
      'trust',
    );
    expect(entry).toEqual({
      name: 't',
      configPath: '.mcp.json',
      transport: 'stdio',
      reason: 'trust',
      state: 'pending',
    });
  });
});
