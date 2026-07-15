// info 工具活动描述生成函数测试
import { getToolActivity } from '../getToolActivity';

describe('getToolActivity', () => {
  it('bash 工具生成执行命令描述', () => {
    const result = getToolActivity('bash', { command: 'ls -la' });
    expect(result).toBe('执行命令: ls -la');
  });

  it('bash 工具命令超过 50 字符截断', () => {
    const longCommand = 'a'.repeat(100);
    const result = getToolActivity('bash', { command: longCommand });
    expect(result).toBe(`执行命令: ${'a'.repeat(50)}`);
  });

  it('bash 工具支持 input 参数', () => {
    const result = getToolActivity('bash', { input: 'echo hello' });
    expect(result).toBe('执行命令: echo hello');
  });

  it('read 工具生成读取文件描述', () => {
    const result = getToolActivity('read', { path: '/tmp/test.ts' });
    expect(result).toBe('读取文件: /tmp/test.ts');
  });

  it('read 工具支持 file_path 参数', () => {
    const result = getToolActivity('read', { file_path: '/tmp/test.ts' });
    expect(result).toBe('读取文件: /tmp/test.ts');
  });

  it('write 工具生成写入文件描述', () => {
    const result = getToolActivity('write', { path: '/tmp/out.ts' });
    expect(result).toBe('写入文件: /tmp/out.ts');
  });

  it('edit 工具生成编辑文件描述', () => {
    const result = getToolActivity('edit', { path: '/tmp/edit.ts' });
    expect(result).toBe('编辑文件: /tmp/edit.ts');
  });

  it('grep 工具生成搜索描述', () => {
    const result = getToolActivity('grep', { pattern: 'TODO' });
    expect(result).toBe('搜索: TODO');
  });

  it('web_search 工具生成搜索描述', () => {
    const result = getToolActivity('web_search', { query: 'react hooks' });
    expect(result).toBe('搜索: react hooks');
  });

  it('skill 工具生成 Skill 描述', () => {
    const result = getToolActivity('skill', { skillName: 'brainstorming' });
    expect(result).toBe('Skill: brainstorming');
  });

  it('mcp_ 前缀工具生成 MCP 工具描述', () => {
    const result = getToolActivity('mcp_custom_tool', {});
    expect(result).toBe('MCP 工具: custom_tool');
  });

  it('未知工具生成默认描述', () => {
    const result = getToolActivity('custom_tool', {});
    expect(result).toBe('调用工具: custom_tool');
  });

  it('工具名大小写不敏感', () => {
    expect(getToolActivity('BASH', { command: 'ls' })).toBe('执行命令: ls');
  });
});
