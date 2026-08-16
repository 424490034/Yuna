// info Claude 角色模型（detailed models）工具测试

import {
  CLAUDE_DETAILED_MODEL_ENV_KEYS,
  CLAUDE_MODEL_ENV_KEYS,
  collectClaudeDetailedModels,
  hasClaudeDetailedModels,
  stripClaudeDetailedModels,
  stripClaudeOneMMarker,
} from '../claudeModels';

describe('stripClaudeOneMMarker', () => {
  it('剥离 1M marker 后缀', () => {
    expect(stripClaudeOneMMarker('claude-opus [1M]')).toBe('claude-opus');
  });

  it('无 marker 时原样返回', () => {
    expect(stripClaudeOneMMarker('claude-opus')).toBe('claude-opus');
  });

  it('大小写不敏感', () => {
    expect(stripClaudeOneMMarker('claude-opus [1m] ')).toBe('claude-opus');
  });
});

describe('hasClaudeDetailedModels', () => {
  it('存在角色模型时返回 true', () => {
    expect(hasClaudeDetailedModels({ env: { ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5 [1M]' } })).toBe(true);
  });

  it('仅 subagent 时返回 false', () => {
    expect(hasClaudeDetailedModels({ env: { CLAUDE_CODE_SUBAGENT_MODEL: 'claude-sonnet' } })).toBe(false);
  });

  it('空值或缺失时返回 false', () => {
    expect(hasClaudeDetailedModels({})).toBe(false);
    expect(hasClaudeDetailedModels({ env: { ANTHROPIC_DEFAULT_OPUS_MODEL: '  ' } })).toBe(false);
  });
});

describe('stripClaudeDetailedModels', () => {
  it('移除 4 角色模型 env 键但保留 subagent 与主模型（对齐原版语义）', () => {
    const config = {
      env: {
        ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus',
        ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'Opus',
        CLAUDE_CODE_SUBAGENT_MODEL: 'claude-sonnet',
        ANTHROPIC_MODEL: 'claude-sonnet',
      },
    };
    expect(stripClaudeDetailedModels(config)).toEqual({
      env: {
        CLAUDE_CODE_SUBAGENT_MODEL: 'claude-sonnet',
        ANTHROPIC_MODEL: 'claude-sonnet',
      },
    });
  });

  it('env 清空后整体移除 env 段', () => {
    expect(stripClaudeDetailedModels({ env: { ANTHROPIC_DEFAULT_FABLE_MODEL: 'claude-fable' } })).toEqual({});
  });
});

describe('collectClaudeDetailedModels', () => {
  it('提取合法角色模型 env 键（含 subagent 与 name 键）', () => {
    const collected = collectClaudeDetailedModels({
      env: {
        ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5 [1M]',
        ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'Opus 5',
        CLAUDE_CODE_SUBAGENT_MODEL: 'claude-sonnet',
        ANTHROPIC_MODEL: 'claude-sonnet', // 非角色模型，不应保留
      },
    });
    expect(collected).toEqual({
      ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5 [1M]',
      ANTHROPIC_DEFAULT_OPUS_MODEL_NAME: 'Opus 5',
      CLAUDE_CODE_SUBAGENT_MODEL: 'claude-sonnet',
    });
  });

  it('值为空白时剔除对应角色模型', () => {
    const collected = collectClaudeDetailedModels({
      env: { ANTHROPIC_DEFAULT_HAIKU_MODEL: '   ', ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME: 'Haiku' },
    });
    expect(collected).toEqual({});
  });

  it('name 键仅随 model 键保留', () => {
    const collected = collectClaudeDetailedModels({
      env: { ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME: 'Haiku' },
    });
    expect(collected).toEqual({});
  });

  it('env 键全集覆盖 model+name+subagent', () => {
    expect(CLAUDE_DETAILED_MODEL_ENV_KEYS).toHaveLength(8);
    expect(CLAUDE_MODEL_ENV_KEYS).toContain('CLAUDE_CODE_SUBAGENT_MODEL');
  });
});
