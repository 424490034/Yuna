// info 工具渲染器注册表测试
import {
  registerToolRenderer,
  getToolRenderer,
  getRegisteredToolNames,
} from '../toolRendererRegistry';
import { McpToolRenderer } from '../McpToolRenderer';
import { BashToolRenderer } from '../BashToolRenderer';
import { SkillToolRenderer } from '../SkillToolRenderer';
import {
  AdaptedReadToolRenderer,
  AdaptedWriteToolRenderer,
  AdaptedEditToolRenderer,
  AdaptedWebSearchToolRenderer,
  AdaptedWebFetchToolRenderer,
  AdaptedGrepToolRenderer,
} from '../AgentExecutionTimelineAdapters';
import { AgentToolRenderer } from '../AgentToolRenderer';
import { AskUserQuestionRenderer } from '../AskUserQuestionRenderer';

describe('toolRendererRegistry', () => {
  it('bash 工具已注册', () => {
    expect(getToolRenderer('bash')).toBe(BashToolRenderer);
  });

  it('read 工具已注册（使用 AdaptedReadToolRenderer）', () => {
    expect(getToolRenderer('read')).toBe(AdaptedReadToolRenderer);
  });

  it('write 工具已注册（使用 AdaptedWriteToolRenderer）', () => {
    expect(getToolRenderer('write')).toBe(AdaptedWriteToolRenderer);
  });

  it('edit 工具已注册（使用 AdaptedEditToolRenderer）', () => {
    expect(getToolRenderer('edit')).toBe(AdaptedEditToolRenderer);
  });

  it('web_search 工具已注册（使用 AdaptedWebSearchToolRenderer）', () => {
    expect(getToolRenderer('web_search')).toBe(AdaptedWebSearchToolRenderer);
  });

  it('web_fetch 工具已注册', () => {
    expect(getToolRenderer('web_fetch')).toBe(AdaptedWebFetchToolRenderer);
  });

  it('grep 工具已注册（使用 AdaptedGrepToolRenderer）', () => {
    expect(getToolRenderer('grep')).toBe(AdaptedGrepToolRenderer);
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
    expect(getToolRenderer('READ')).toBe(AdaptedReadToolRenderer);
  });

  it('getRegisteredToolNames 返回已注册工具名列表', () => {
    const names = getRegisteredToolNames();
    expect(names).toContain('bash');
    expect(names).toContain('read');
    expect(names).toContain('write');
    expect(names).toContain('web_fetch');
    expect(names).toContain('mcp_*');
    expect(names).toContain('agent');
    expect(names).toContain('ask_user_question');
  });

  it('agent 工具已注册', () => {
    expect(getToolRenderer('agent')).toBe(AgentToolRenderer);
  });

  it('ask_user_question 工具已注册', () => {
    expect(getToolRenderer('ask_user_question')).toBe(AskUserQuestionRenderer);
  });

  it('registerToolRenderer 可注册自定义渲染器', () => {
    const CustomRenderer = (() => null) as unknown as typeof McpToolRenderer;
    registerToolRenderer('custom_tool', CustomRenderer);
    expect(getToolRenderer('custom_tool')).toBe(CustomRenderer);
  });
});
