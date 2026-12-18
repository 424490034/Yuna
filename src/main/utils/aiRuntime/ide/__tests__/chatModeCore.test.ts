import {
  IDE_ASK_MODE_PROMPT,
  IDE_DEBUG_MODE_PROMPT,
  isModeWithoutMcpTools,
  parseIdeComposerMode,
  shouldStripMcpToolName,
  temperatureForIdeComposerMode,
} from '../chat/chatModeCore';

describe('chatModeCore 会话模式纯核心', () => {
  it('parseIdeComposerMode 合法模式透传', () => {
    expect(parseIdeComposerMode('agent')).toBe('agent');
    expect(parseIdeComposerMode('plan')).toBe('plan');
    expect(parseIdeComposerMode('team')).toBe('team');
    expect(parseIdeComposerMode('debug')).toBe('debug');
    expect(parseIdeComposerMode('ask')).toBe('ask');
  });

  it('parseIdeComposerMode 非法值回退 agent', () => {
    expect(parseIdeComposerMode(undefined)).toBe('agent');
    expect(parseIdeComposerMode(null)).toBe('agent');
    expect(parseIdeComposerMode('')).toBe('agent');
    expect(parseIdeComposerMode(123)).toBe('agent');
    expect(parseIdeComposerMode({ mode: 'plan' })).toBe('agent');
  });

  it('parseIdeComposerMode 大小写不敏感', () => {
    // info 第三方/调试调用传大写不再静默放宽为 agent（门控方向失效防护）
    expect(parseIdeComposerMode('PLAN')).toBe('plan');
    expect(parseIdeComposerMode(' Ask ')).toBe('ask');
  });

  it('temperatureForIdeComposerMode 输出固定温度映射', () => {
    expect(temperatureForIdeComposerMode('plan')).toBe(0.3);
    expect(temperatureForIdeComposerMode('team')).toBe(0.4);
    expect(temperatureForIdeComposerMode('debug')).toBe(0.25);
    expect(temperatureForIdeComposerMode('ask')).toBe(0.65);
    expect(temperatureForIdeComposerMode('agent')).toBe(0.3);
  });

  it('isModeWithoutMcpTools 仅 ask/debug 剥离 MCP', () => {
    expect(isModeWithoutMcpTools('ask')).toBe(true);
    expect(isModeWithoutMcpTools('debug')).toBe(true);
    expect(isModeWithoutMcpTools('agent')).toBe(false);
    expect(isModeWithoutMcpTools('plan')).toBe(false);
    expect(isModeWithoutMcpTools('team')).toBe(false);
    expect(isModeWithoutMcpTools(undefined)).toBe(false);
  });

  it('shouldStripMcpToolName 仅命中 mcp__ 前缀工具', () => {
    expect(shouldStripMcpToolName('mcp__feishu__send_message')).toBe(true);
    expect(shouldStripMcpToolName('mcp__x')).toBe(true);
    expect(shouldStripMcpToolName('mcp_resource')).toBe(false);
    expect(shouldStripMcpToolName('read_file')).toBe(false);
    expect(shouldStripMcpToolName('list_mcp_resources')).toBe(false);
    expect(shouldStripMcpToolName('web__search')).toBe(false);
  });

  it('ask/debug 提示词块包含模式关键语义', () => {
    // info Ask：只读语义 / 解释优先 / 不主动改仓库（现文案允许只读工具查看代码）
    expect(IDE_ASK_MODE_PROMPT).toContain('问答模式');
    expect(IDE_ASK_MODE_PROMPT).toContain('只读工具');
    expect(IDE_ASK_MODE_PROMPT).toContain('禁止任何写操作');
    expect(IDE_ASK_MODE_PROMPT).toContain('不要假设用户想改动仓库');
    // info Debug：根因 / 最小复现 / 最小修复 / 验证
    expect(IDE_DEBUG_MODE_PROMPT).toContain('调试模式');
    expect(IDE_DEBUG_MODE_PROMPT).toContain('根因');
    expect(IDE_DEBUG_MODE_PROMPT).toContain('最小修复');
  });
});
