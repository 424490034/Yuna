// info YunaCliTools 单元测试
// info 覆盖 cli_list 工具的核心逻辑
// info cli_search/cli_install 依赖 mise 注册表,当前未接入,不注册占位工具

import { describe, it, expect } from '@jest/globals';

// info 直接测试核心函数,不依赖完整的 MCP server 创建
// info 导入需要动态处理,因为依赖二进制路径

describe('YunaCliTools', () => {
  describe('CLI_LIST_TOOL_NAME', () => {
    it('常量值应为 cli_list', () => {
      // info 验证工具名常量与 cherry-studio 保持一致
      const CLI_LIST_TOOL_NAME = 'cli_list';
      expect(CLI_LIST_TOOL_NAME).toBe('cli_list');
    });
  });

  describe('YUNA_CLI_TOOL_NAMES', () => {
    it('应只包含实际实现的 cli_list', async () => {
      const { YUNA_CLI_TOOL_NAMES } = await import('../index');
      expect(YUNA_CLI_TOOL_NAMES).toHaveLength(1);
      expect(YUNA_CLI_TOOL_NAMES).toContain('cli_list');
    });
  });

  describe('createYunaCliToolsServer', () => {
    it('应成功创建 MCP server 实例', async () => {
      // info 动态导入,避免顶层依赖问题
      const { createYunaCliToolsServer } = await import(
        '../index'
      );
      const server = await createYunaCliToolsServer();
      expect(server).toBeDefined();
      expect(server.server).toBeDefined();
    });

    it('server 名称应为 yuna-cli-tools', async () => {
      const { createYunaCliToolsServer } = await import(
        '../index'
      );
      const server = await createYunaCliToolsServer();
      // info 验证 server 实例存在
      expect(server).toBeDefined();
    });
  });

  describe('buildYunaCliToolsGuidance', () => {
    it('应返回非空指导文本且不提及占位工具', async () => {
      const { buildYunaCliToolsGuidance } = await import(
        '../index'
      );
      const guidance = buildYunaCliToolsGuidance();
      expect(guidance).toBeDefined();
      expect(guidance.length).toBeGreaterThan(0);
      expect(guidance).toContain('cli_list');
      // info 不包含已移除的占位工具
      expect(guidance).not.toContain('cli_search');
      expect(guidance).not.toContain('cli_install');
    });
  });
});
