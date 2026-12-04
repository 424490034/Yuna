// info MCP 自主安装设置在现有内置设置体系中的默认值测试
// info 确认新增 mcpAdmin 配置段默认关闭、白名单为空，不影响既有设置结构

import { describe, it, expect } from '@jest/globals';
import { defaultBuiltinMcpSettings } from '../../builtinSettings';

describe('MCP 自主安装设置默认值', () => {
  it('默认关闭且白名单为空', () => {
    const settings = defaultBuiltinMcpSettings();
    expect(settings.mcpAdmin.enabled).toBe(false);
    expect(settings.mcpAdmin.whitelist.packages).toEqual([]);
    expect(settings.mcpAdmin.whitelist.urls).toEqual([]);
    expect(settings.mcpAdmin.whitelist.commands).toEqual([]);
  });

  it('既有设置字段保持可用', () => {
    const settings = defaultBuiltinMcpSettings();
    expect(Array.isArray(settings.filesystem.allowedRoots)).toBe(true);
    expect(settings.fetch.timeoutMs).toBeGreaterThan(0);
    expect(settings.onDemandEnabled).toEqual([]);
  });
});
