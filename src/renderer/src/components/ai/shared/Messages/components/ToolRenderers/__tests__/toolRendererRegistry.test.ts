// info 工具渲染器注册表测试
import {
  registerToolRenderer,
  getToolRenderer,
  getRegisteredToolNames,
} from '../toolRendererRegistry';
import { McpToolRenderer } from '../McpToolRenderer';
import { BashToolRenderer } from '../BashToolRenderer';
import { FileToolRenderer } from '../FileToolRenderer';
import { SearchToolRenderer } from '../SearchToolRenderer';
import { SkillToolRenderer } from '../SkillToolRenderer';

describe('toolRendererRegistry', () => {
  it('bash 工具已注册', () => {
    expect(getToolRenderer('bash')).toBe(BashToolRenderer);
  });

  it('read 工具已注册', () => {
    expect(getToolRenderer('read')).toBe(FileToolRenderer);
  });

  it('write 工具已注册', () => {
    expect(getToolRenderer('write')).toBe(FileToolRenderer);
  });

  it('edit 工具已注册', () => {
    expect(getToolRenderer('edit')).toBe(FileToolRenderer);
  });

  it('web_search 工具已注册', () => {
    expect(getToolRenderer('web_search')).toBe(SearchToolRenderer);
  });

  it('skill 工具已注册', () => {
    expect(getToolRenderer('skill')).toBe(SkillToolRenderer);
  });

  it('mcp_ 前缀工具路由到 McpToolRenderer', () => {
    expect(getToolRenderer('mcp_anything')).toBe(McpToolRenderer);
  });

  it('未注册工具返回 undefined', () => {
    expect(getToolRenderer('nonexistent_tool')).toBeUndefined();
  });

  it('工具名大小写不敏感', () => {
    expect(getToolRenderer('BASH')).toBe(BashToolRenderer);
    expect(getToolRenderer('Read')).toBe(FileToolRenderer);
  });

  it('getRegisteredToolNames 返回已注册工具名列表', () => {
    const names = getRegisteredToolNames();
    expect(names).toContain('bash');
    expect(names).toContain('read');
    expect(names).toContain('write');
    expect(names).toContain('mcp_*');
  });

  it('registerToolRenderer 可注册自定义渲染器', () => {
    const CustomRenderer = (() => null) as unknown as typeof McpToolRenderer;
    registerToolRenderer('custom_tool', CustomRenderer);
    expect(getToolRenderer('custom_tool')).toBe(CustomRenderer);
  });
});
