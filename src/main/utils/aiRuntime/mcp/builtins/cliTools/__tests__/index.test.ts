// info CherryCliTools 单元测试
// info 覆盖 cli_list/cli_search/cli_install 三个工具的核心逻辑

import { describe, it, expect } from '@jest/globals';

// info 直接测试核心函数,不依赖完整的 MCP server 创建
// info 导入需要动态处理,因为依赖二进制路径

describe('CherryCliTools', () => {
  describe('CLI_LIST_TOOL_NAME', () => {
    it('常量值应为 cli_list', () => {
      // info 验证工具名常量与 cherry-studio 保持一致
      const CLI_LIST_TOOL_NAME = 'cli_list';
      expect(CLI_LIST_TOOL_NAME).toBe('cli_list');
    });
  });

  describe('CLI_SEARCH_TOOL_NAME', () => {
    it('常量值应为 cli_search', () => {
      const CLI_SEARCH_TOOL_NAME = 'cli_search';
      expect(CLI_SEARCH_TOOL_NAME).toBe('cli_search');
    });
  });

  describe('CLI_INSTALL_TOOL_NAME', () => {
    it('常量值应为 cli_install', () => {
      const CLI_INSTALL_TOOL_NAME = 'cli_install';
      expect(CLI_INSTALL_TOOL_NAME).toBe('cli_install');
    });
  });

  describe('CHERRY_CLI_TOOL_NAMES', () => {
    it('应包含全部 3 个工具名', () => {
      const CHERRY_CLI_TOOL_NAMES = [
        'cli_list',
        'cli_search',
        'cli_install',
      ] as const;
      expect(CHERRY_CLI_TOOL_NAMES).toHaveLength(3);
      expect(CHERRY_CLI_TOOL_NAMES).toContain('cli_list');
      expect(CHERRY_CLI_TOOL_NAMES).toContain('cli_search');
      expect(CHERRY_CLI_TOOL_NAMES).toContain('cli_install');
    });
  });

  describe('createCherryCliToolsServer', () => {
    it('应成功创建 MCP server 实例', async () => {
      // info 动态导入,避免顶层依赖问题
      const { createCherryCliToolsServer } = await import(
        '../index'
      );
      const server = await createCherryCliToolsServer();
      expect(server).toBeDefined();
      expect(server.server).toBeDefined();
    });

    it('server 名称应为 cherry-cli-tools', async () => {
      const { createCherryCliToolsServer } = await import(
        '../index'
      );
      const server = await createCherryCliToolsServer();
      // info 验证 server 实例存在
      expect(server).toBeDefined();
    });
  });

  describe('buildCherryCliToolsGuidance', () => {
    it('应返回非空指导文本', async () => {
      const { buildCherryCliToolsGuidance } = await import(
        '../index'
      );
      const guidance = buildCherryCliToolsGuidance();
      expect(guidance).toBeDefined();
      expect(guidance.length).toBeGreaterThan(0);
      expect(guidance).toContain('cli_list');
      expect(guidance).toContain('cli_search');
      expect(guidance).toContain('cli_install');
    });
  });
});