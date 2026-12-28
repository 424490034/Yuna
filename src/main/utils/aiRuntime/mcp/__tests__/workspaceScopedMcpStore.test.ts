/**
 * @jest-environment node
 */
// info MCP 配置库按工作区根合并：工作区直连发现 + 项目插件贡献 + 运行时按 id 解析
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../ide/plugins/pluginRuntimeService', () => ({
  ...jest.requireActual('../../ide/plugins/pluginRuntimeService'),
  collectPluginMcpServerConfigs: jest.fn(),
}));

import { McpServerStore } from '../../../nodeServer/store/ai/mcp';
import { collectPluginMcpServerConfigs } from '../../ide/plugins/pluginRuntimeService';

/** 构造插件贡献配置 */
function pluginConfig(workspaceRoot: string | null): Record<string, unknown> {
  return {
    id: 'plugin-mcp:root:fs',
    name: 'plugin-fs',
    transport: 'stdio',
    command: 'node',
    args: ['fs.js'],
    env: {},
    headers: {},
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 5000,
    isActive: true,
    shareWithOpenclaw: true,
    createdAt: 0,
    updatedAt: 0,
    source: 'imported',
    pluginManaged: true,
    workspaceRoot,
  };
}

describe('McpServerStore workspace-scoped read', () => {
  it('getAll(root) 合并工作区配置与插件贡献并登记运行时可解析', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-store-ws-'));
    const querySpy = jest
      .spyOn(
        McpServerStore as unknown as {
          querySql: (...args: unknown[]) => Promise<unknown>;
        },
        'querySql',
      )
      .mockResolvedValue({ list: [] });
    try {
      await fs.writeFile(
        path.join(root, '.mcp.json'),
        JSON.stringify({ mcpServers: { demo: { command: 'npx', args: ['-y', '@demo/mcp'] } } }),
        'utf-8',
      );
      (collectPluginMcpServerConfigs as jest.Mock).mockResolvedValue([pluginConfig(root)]);

      const configs = await McpServerStore.getAll(root);
      const byName = new Map(configs.map((config) => [config.name, config]));
      expect(collectPluginMcpServerConfigs).toHaveBeenCalledWith(root);
      expect(byName.has('plugin-fs')).toBe(true);
      const demo = byName.get('demo');
      expect(demo?.isTrusted).toBe(true);
      expect(demo?.isActive).toBe(true);
      expect(demo?.source).toBe('workspace');
      expect(demo?.command).toBe('npx');

      const byId = await McpServerStore.getById(demo?.id ?? 'missing', root);
      expect(byId?.name).toBe('demo');
    } finally {
      querySpy.mockRestore();
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
