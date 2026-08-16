/**
 * @jest-environment node
 */
// info MCP 工具命名工具函数单元测试
// info 覆盖 buildToolName / isMcpToolForServer

import {
  buildToolName,
  isMcpToolForServer,
} from '../mcpTools';

describe('mcp/mcpTools: buildToolName', () => {
  // info 测试 1: 标准名称生成
  it('生成标准工具名 mcp__<server>__<tool>', () => {
    expect(buildToolName('my-server', 'search')).toBe('mcp__my-server__search');
  });

  // info 测试 2: 特殊字符替换为下划线
  it('特殊字符替换为下划线', () => {
    expect(buildToolName('my.server', 'my.tool')).toBe('mcp__my_server__my_tool');
  });

  // info 测试 3: 超长名称截断并附加 hash 后缀
  it('超长名称截断后附加 hash 后缀,长度不超过 63', () => {
    const longToolName = 'a'.repeat(100);
    const name = buildToolName('srv', longToolName);
    expect(name.length).toBeLessThanOrEqual(63);
    expect(name.startsWith('mcp__srv__')).toBe(true);
    // info 截断后包含 hash 分隔符 _
    expect(name).toMatch(/_[a-z0-9]{6}$/);
  });

  // info 测试 4: 相同输入产生相同 hash(确定性)
  it('相同输入产生相同的截断名称', () => {
    const longToolName = 'a'.repeat(100);
    expect(buildToolName('srv', longToolName)).toBe(buildToolName('srv', longToolName));
  });
});

describe('mcp/mcpTools: isMcpToolForServer', () => {
  // info 测试 1: 命中前缀返回 true
  it('工具名匹配 server 前缀返回 true', () => {
    expect(isMcpToolForServer('mcp__my-server__search', 'my-server')).toBe(true);
  });

  // info 测试 2: 不匹配返回 false
  it('工具名不匹配 server 前缀返回 false', () => {
    expect(isMcpToolForServer('mcp__other-server__search', 'my-server')).toBe(false);
  });

  // info 测试 3: server 名含特殊字符时安全化后比较
  it('server 名含特殊字符时安全化后比较', () => {
    expect(isMcpToolForServer('mcp__my_server__search', 'my.server')).toBe(true);
  });
});
