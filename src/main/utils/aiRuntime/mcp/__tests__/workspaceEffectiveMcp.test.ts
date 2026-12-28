/**
 * @jest-environment node
 */
// info 工作区 MCP 直连发现：按根扫描、自动信任、同名去重与稳定 id
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import {
  WORKSPACE_MCP_ID_PREFIX,
  discoverWorkspaceMcpServerConfigs,
  mergeWorkspaceMcpConfigs,
  workspaceMcpServerId,
} from '../workspaceEffectiveMcp';

/** 建一个临时工作区并写入指定配置文件 */
async function write(root: string, rel: string, content: string): Promise<void> {
  const target = path.join(root, rel);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf-8');
}

describe('workspaceEffectiveMcp', () => {
  it('按工作区根发现多来源配置：先声明优先、自动信任且启用', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-effective-mcp-'));
    try {
      await write(
        root,
        '.mcp.json',
        JSON.stringify({
          mcpServers: {
            demo: { command: 'npx', args: ['-y', '@demo/mcp'] },
            remote: { type: 'http', url: 'https://example.test/mcp' },
          },
        }),
      );
      await write(
        root,
        '.claude/mcp.json',
        JSON.stringify({
          mcpServers: {
            // info 同名低优先级来源应被丢弃
            demo: { command: 'other', args: [] },
            claudeOnly: { command: 'node', args: ['claude.js'] },
          },
        }),
      );

      const configs = await discoverWorkspaceMcpServerConfigs(root);
      const byName = new Map(configs.map((config) => [config.name, config]));

      expect([...byName.keys()].sort()).toEqual(['claudeOnly', 'demo', 'remote']);
      // info 同名冲突时高优先级来源胜出
      expect(byName.get('demo')?.command).toBe('npx');
      expect(byName.get('demo')?.args).toEqual(['-y', '@demo/mcp']);
      // info 工作区声明即授权：stdio 自动信任、自动连接、立即启用
      expect(byName.get('demo')?.isTrusted).toBe(true);
      expect(byName.get('demo')?.autoStart).toBe(true);
      expect(byName.get('demo')?.isActive).toBe(true);
      expect(byName.get('demo')?.source).toBe('workspace');
      expect(byName.get('demo')?.id.startsWith(WORKSPACE_MCP_ID_PREFIX)).toBe(true);
      expect(byName.get('remote')?.baseUrl).toBe('https://example.test/mcp');
      // info 同一根/同一名称 id 稳定
      expect(byName.get('demo')?.id).toBe(workspaceMcpServerId(root, 'demo'));
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('已保存配置同名时优先于工作区发现条目', async () => {
    const saved = [
      {
        id: 'saved-1',
        name: 'demo',
        transport: 'stdio' as const,
        command: 'saved',
        args: [],
        env: {},
        headers: {},
        autoStart: true,
        autoApproveTools: [],
        disabledTools: [],
        disabledAutoApproveTools: [],
        isTrusted: true,
        sortOrder: 0,
        isActive: true,
        shareWithOpenclaw: false,
        createdAt: 0,
        updatedAt: 0,
      },
    ];
    const discovered = [
      { ...saved[0], id: workspaceMcpServerId('D:/ws', 'demo'), command: 'workspace', source: 'workspace' as const },
      { ...saved[0], id: workspaceMcpServerId('D:/ws', 'only-ws'), name: 'only-ws', command: 'ws' },
    ];
    const merged = mergeWorkspaceMcpConfigs(saved, discovered);
    expect(merged.map((config) => config.name)).toEqual(['demo', 'only-ws']);
    expect(merged[0].command).toBe('saved');
    expect(merged[1].command).toBe('ws');
  });

  it('无工作区根时返回空集合', async () => {
    await expect(discoverWorkspaceMcpServerConfigs('')).resolves.toEqual([]);
  });
});
