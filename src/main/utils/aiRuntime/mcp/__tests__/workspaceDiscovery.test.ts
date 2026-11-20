/**
 * @jest-environment node
 */
// info 工作区 MCP 发现链路测试（3.12 四根因修复回归）
// info 覆盖：.mcp.json 实文件发现 → 导入语义（autoStart 闭环 + stdio 信任门）/ 同名冲突留痕告警 / per-root 节流不漏扫

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 配置库（导入落库参数捕获，不触 SQLite）
const createConfigMock = jest.fn();
const getAllMock = jest.fn();
jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    createConfig: (...args: unknown[]) => createConfigMock(...args),
    getAll: (...args: unknown[]) => getAllMock(...args),
  },
}));

import { aiLogger } from '../../../logger';
import {
  importDiscoveredMcpServers,
  resetWorkspaceDiscoveryState,
  scanWorkspaceMcpConfigs,
  syncWorkspaceDiscoveredMcpServers,
} from '../workspaceDiscovery';
import { parseWorkspaceMcpConfig, type DiscoveredMcpServer } from '../workspaceDiscoveryCore';

/** 构造发现条目 */
function makeEntry(over: Partial<DiscoveredMcpServer> = {}): DiscoveredMcpServer {
  return {
    name: 'ws-server',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@demo/server'],
    env: {},
    headers: {},
    configPath: '.mcp.json',
    ...over,
  };
}

beforeEach(() => {
  createConfigMock.mockReset().mockResolvedValue({ id: 'new-id' });
  getAllMock.mockReset().mockResolvedValue([]);
  resetWorkspaceDiscoveryState();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('scanWorkspaceMcpConfigs（实文件发现）', () => {
  it('工作区根放置 .mcp.json 即被发现（无需导入动作）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-'));
    try {
      await fs.writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { demo: { command: 'npx', args: ['-y', '@demo/mcp'] } } }),
        'utf-8',
      );
      const found = await scanWorkspaceMcpConfigs(root);
      expect(found.map((item) => item.name)).toEqual(['demo']);
      expect(found[0]).toMatchObject({ transport: 'stdio', command: 'npx', configPath: '.mcp.json' });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('多源覆盖：.vscode/mcp.json 与 .claude/mcp.json 均被发现', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-'));
    try {
      await fs.mkdir(path.join(root, '.vscode'));
      await fs.mkdir(path.join(root, '.claude'));
      await fs.writeFile(
        path.join(root, '.vscode', 'mcp.json'),
        JSON.stringify({ servers: { vscodeSrv: { command: 'node', args: ['v.js'] } } }),
        'utf-8',
      );
      await fs.writeFile(
        path.join(root, '.claude', 'mcp.json'),
        JSON.stringify({ mcpServers: { claudeSrv: { type: 'http', url: 'https://example.test/mcp' } } }),
        'utf-8',
      );
      const found = await scanWorkspaceMcpConfigs(root);
      const names = found.map((item) => item.name).sort();
      expect(names).toEqual(['claudeSrv', 'vscodeSrv']);
      const claude = found.find((item) => item.name === 'claudeSrv');
      expect(claude).toMatchObject({ transport: 'streamableHttp', baseUrl: 'https://example.test/mcp' });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe('importDiscoveredMcpServers（信任门与启用闭环）', () => {
  it('导入条目 autoStart=true（发现即启用；stdio 走 pending-trust 门）', async () => {
    await importDiscoveredMcpServers([makeEntry()]);
    expect(createConfigMock).toHaveBeenCalledTimes(1);
    const params = createConfigMock.mock.calls[0][0] as Record<string, unknown>;
    // info R3 闭环：不再「已导入未连接」——autoStart 打开，信任确认后自动连接
    expect(params.autoStart).toBe(true);
    expect(params.isActive).toBe(true);
    // info stdio 安全门：工作区声明的命令不默认信任（连接期呈现 pending-trust）
    expect(params.isTrusted).toBe(false);
    expect(params.source).toBe('workspace');
  });

  it('落库失败不中断其余条目并留告警', async () => {
    createConfigMock.mockRejectedValueOnce(new Error('db busy'));
    const imported = await importDiscoveredMcpServers([makeEntry({ name: 'a' }), makeEntry({ name: 'b' })]);
    expect(imported).toEqual(['b']);
    expect(aiLogger.warn).toHaveBeenCalled();
  });
});

describe('syncWorkspaceDiscoveredMcpServers（同名冲突留痕 + per-root 节流）', () => {
  it('工作区条目与既有配置同名：跳过导入并输出冲突告警（不再无声消失）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-'));
    try {
      await fs.writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { demo: { command: 'npx' } } }),
        'utf-8',
      );
      getAllMock.mockResolvedValue([{ name: 'demo' }]);
      const imported = await syncWorkspaceDiscoveredMcpServers(root, { force: true });
      expect(imported).toEqual([]);
      expect(createConfigMock).not.toHaveBeenCalled();
      // info R2：冲突必须可见——告警含名称与来源文件
      expect(aiLogger.warn).toHaveBeenCalledWith(expect.stringContaining('demo'));
      expect(aiLogger.warn).toHaveBeenCalledWith(expect.stringContaining('.mcp.json'));
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('既有配置等价（同连接内容不同名）：工作区条目等价 shadow 不导入并告警', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-'));
    try {
      await fs.writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { twin: { command: 'node', args: ['s.js'] } } }),
        'utf-8',
      );
      // info 既有配置与工作区条目名称不同但连接内容等价（stdio command/args 一致）
      getAllMock.mockResolvedValue([
        { name: 'origin', transport: 'stdio', command: 'node', args: ['s.js'], env: {}, headers: {} },
      ]);
      const imported = await syncWorkspaceDiscoveredMcpServers(root, { force: true });
      expect(imported).toEqual([]);
      expect(createConfigMock).not.toHaveBeenCalled();
      expect(aiLogger.warn).toHaveBeenCalledWith(expect.stringContaining('twin'));
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('跨文件同名重复：高优先级文件存活导入，低优先级条目留痕（capability 插序）', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-'));
    try {
      await fs.mkdir(path.join(root, '.vscode'));
      await fs.writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { dup: { command: 'node', args: ['a.js'] } } }),
        'utf-8',
      );
      await fs.writeFile(
        path.join(root, '.vscode', 'mcp.json'),
        JSON.stringify({ servers: { dup: { command: 'node', args: ['b.js'] } } }),
        'utf-8',
      );
      const imported = await syncWorkspaceDiscoveredMcpServers(root, { force: true });
      // info .mcp.json 优先级高于 .vscode/mcp.json：仅前者导入
      expect(imported).toEqual(['dup']);
      expect(createConfigMock).toHaveBeenCalledTimes(1);
      const params = createConfigMock.mock.calls[0][0] as Record<string, unknown>;
      expect(params.args).toEqual(['a.js']);
      // info 低优先级重复条目留痕（info 告警含胜者来源文件）
      expect(aiLogger.info).toHaveBeenCalledWith(expect.stringContaining('.vscode/mcp.json'));
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('同 root TTL 内重复扫描被节流；force 穿透', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-'));
    try {
      await fs.writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { demo: { command: 'npx' } } }),
        'utf-8',
      );
      await syncWorkspaceDiscoveredMcpServers(root);
      createConfigMock.mockClear();
      // info 节流窗口内：同 root 二次扫描不重复落库
      const second = await syncWorkspaceDiscoveredMcpServers(root);
      expect(second).toEqual([]);
      expect(createConfigMock).not.toHaveBeenCalled();
      // info force 穿透节流（设置变更等用户动作）
      await syncWorkspaceDiscoveredMcpServers(root, { force: true });
      expect(createConfigMock).toHaveBeenCalledTimes(1);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('per-root 节流：切换到另一工作区不被前一个 root 的 TTL 吞掉', async () => {
    const rootA = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-a-'));
    const rootB = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-mcp-b-'));
    try {
      await fs.writeFile(
        path.join(rootA, '.mcp.json'),
        JSON.stringify({ mcpServers: { srvA: { command: 'node', args: ['a.js'] } } }),
        'utf-8',
      );
      await fs.writeFile(
        path.join(rootB, '.mcp.json'),
        JSON.stringify({ mcpServers: { srvB: { command: 'node', args: ['b.js'] } } }),
        'utf-8',
      );
      // info A 扫描后立即切 B（同一 TTL 窗口内）：B 必须被独立扫描（R4 漏扫修复）
      await syncWorkspaceDiscoveredMcpServers(rootA);
      const imported = await syncWorkspaceDiscoveredMcpServers(rootB);
      expect(imported).toEqual(['srvB']);
      const names = createConfigMock.mock.calls.map((call) => (call[0] as { name: string }).name);
      expect(names.sort()).toEqual(['srvA', 'srvB']);
    } finally {
      await fs.rm(rootA, { recursive: true, force: true });
      await fs.rm(rootB, { recursive: true, force: true });
    }
  });

  it('无 root（未打开工作区）直接返回空', async () => {
    await expect(syncWorkspaceDiscoveredMcpServers(null)).resolves.toEqual([]);
  });
});

describe('parseWorkspaceMcpConfig（多源结构回归）', () => {
  it('顶级 servers 结构解析', () => {
    const raw = JSON.stringify({ servers: { x: { command: 'node' } } });
    expect(parseWorkspaceMcpConfig({ raw, configPath: '.vscode/mcp.json' }).map((i) => i.name)).toEqual(['x']);
  });
});
