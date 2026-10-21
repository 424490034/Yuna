// info sanitize 白名单校验测试（configBlob 仅保留受管/可写字段）
import {
  sanitizeCliConfigBlob,
  sanitizeClaudeConfigBlob,
  sanitizeOpenCodeConfigBlob,
  sanitizeKimiConfigBlob,
} from '../sanitize';

// info Claude env 布尔开关透传（白名单键 true/false 保留）
describe('sanitizeClaudeConfigBlob', () => {
  it('保留白名单 env 布尔开关并合并角色模型键', () => {
    const result = sanitizeClaudeConfigBlob({
      permissions: { defaultMode: 'acceptEdits' },
      effortLevel: 'high',
      env: {
        ENABLE_TOOL_SEARCH: true,
        DISABLE_AUTOUPDATER: false,
        ANTHROPIC_MODEL: 'claude-sonnet-4',
      },
      attribution: { commit: '', pr: '' },
    });
    expect(result.permissions).toEqual({ defaultMode: 'acceptEdits' });
    expect(result.effortLevel).toBe('high');
    expect(result.env).toEqual({ ENABLE_TOOL_SEARCH: true, DISABLE_AUTOUPDATER: false });
    expect(result.attribution).toEqual({ commit: '', pr: '' });
  });

  it('剔除白名单外的 env 键与非法权限/推理值', () => {
    const result = sanitizeClaudeConfigBlob({
      permissions: { defaultMode: 'evil' },
      effortLevel: 'ultra',
      env: {
        ENABLE_TOOL_SEARCH: 'yes',
        MY_CUSTOM_KEY: true,
        CLAUDE_CODE_DISABLE_1M_CONTEXT: true,
      },
    });
    expect(result.permissions).toBeUndefined();
    expect(result.effortLevel).toBeUndefined();
    expect(result.env).toEqual({ CLAUDE_CODE_DISABLE_1M_CONTEXT: true });
  });

  it('保留字符串开关值（true/1/0），剔除非法字符串', () => {
    const result = sanitizeClaudeConfigBlob({
      env: {
        ENABLE_TOOL_SEARCH: 'true',
        DISABLE_AUTOUPDATER: '1',
        CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
        DISABLE_COMPACT: 'yes', // 非法值，剔除
      },
    });
    expect(result.env).toEqual({
      ENABLE_TOOL_SEARCH: 'true',
      DISABLE_AUTOUPDATER: '1',
      CLAUDE_CODE_ATTRIBUTION_HEADER: '0',
    });
  });

  // info mcpServers 透传修复：不再被白名单剥离
  it('保留 mcpServers 用户配置（不再剥离）', () => {
    const mcpServers = {
      filesystem: { type: 'stdio', command: 'npx', args: ['-y', 'fs-mcp'] },
    };
    const result = sanitizeClaudeConfigBlob({ mcpServers });
    expect(result.mcpServers).toEqual(mcpServers);
  });

  it('mcpServers 非对象或空对象时不产出该键', () => {
    expect(sanitizeClaudeConfigBlob({ mcpServers: 'bad' }).mcpServers).toBeUndefined();
    expect(sanitizeClaudeConfigBlob({ mcpServers: {} }).mcpServers).toBeUndefined();
  });
});

// info OpenCode configBlob 白名单（autoCompact/permissionMode/reasoningEnabled）
describe('sanitizeOpenCodeConfigBlob', () => {
  it('仅保留可写字段，推理开关转布尔标记', () => {
    const result = sanitizeOpenCodeConfigBlob({
      autoCompact: true,
      permissionMode: 'ask',
      env: { OPENCODE_REASONING: 'true' },
      maxTurns: 10,
    });
    expect(result).toEqual({ autoCompact: true, permissionMode: 'ask', reasoningEnabled: true });
  });

  it('OPENCODE_REASONING 非 true 时不产出推理标记与 env 段', () => {
    const result = sanitizeOpenCodeConfigBlob({ env: { OPENCODE_REASONING: 'false' } });
    expect(result.env).toBeUndefined();
    expect(result.reasoningEnabled).toBeUndefined();
  });
});

// info Kimi configBlob 白名单（顶层 + section）
describe('sanitizeKimiConfigBlob', () => {
  it('保留顶层与 section 可写键，剔除非法权限值', () => {
    const result = sanitizeKimiConfigBlob({
      default_permission_mode: 'yolo',
      telemetry: true,
      merge_all_available_skills: false,
      thinking: { enabled: true },
      background: { keep_alive_on_exit: true },
      experimental: { micro_compaction: false },
      other: 'drop',
    });
    expect(result).toEqual({
      default_permission_mode: 'yolo',
      telemetry: true,
      merge_all_available_skills: false,
      thinking: { enabled: true },
      background: { keep_alive_on_exit: true },
      experimental: { micro_compaction: false },
    });
  });
});

// info 按工具分发入口（分发键与工具 id 一致）
describe('sanitizeCliConfigBlob 分发', () => {
  it('opencode 分发到 OpenCode 白名单', () => {
    const result = sanitizeCliConfigBlob('opencode', { autoCompact: true, maxTurns: 10 });
    expect(result).toEqual({ autoCompact: true });
  });

  it('claude-code 分发到 Claude 白名单', () => {
    const result = sanitizeCliConfigBlob('claude-code', { permissions: { defaultMode: 'plan' } });
    expect(result.permissions).toEqual({ defaultMode: 'plan' });
  });
});
