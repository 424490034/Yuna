/**
 * modelPromptCore 测试：模型子串最长匹配、模板回退、委派档位回退与缓存指纹稳定。
 */

import {
  applyModelDelegationTier,
  buildModelPromptFingerprint,
  matchLongestModelPattern,
  normalizeModelDelegationTierMap,
  normalizeModelPromptTemplateMap,
  parseModelPromptSettings,
  resolveModelDelegationTier,
  resolveModelPromptTemplate,
} from '../modelPromptCore';

describe('matchLongestModelPattern 模型子串最长匹配', () => {
  it('大小写不敏感，长模式优先于短模式', () => {
    const match = matchLongestModelPattern(
      {
        claude: 'short',
        'anthropic/claude-sonnet': 'long',
      },
      'Anthropic/Claude-Sonnet-4',
    );
    expect(match).toEqual({ pattern: 'anthropic/claude-sonnet', value: 'long' });
  });

  it('同长度模式按配置顺序取先出现者', () => {
    const match = matchLongestModelPattern(
      {
        'gpt-5': 'first',
        'gpt-6': 'second',
      },
      'openai/gpt-5',
    );
    expect(match?.value).toBe('first');
  });

  it('未知模型、空模型与空配置均返回 null', () => {
    expect(matchLongestModelPattern({ claude: 'x' }, 'gemini-3')).toBeNull();
    expect(matchLongestModelPattern({ claude: 'x' }, undefined)).toBeNull();
    expect(matchLongestModelPattern({}, 'claude-4')).toBeNull();
  });

  it('忽略空白模式，不把空串当作通配', () => {
    const match = matchLongestModelPattern({ '  ': 'blank', claude: 'ok' }, 'claude-4');
    expect(match).toEqual({ pattern: 'claude', value: 'ok' });
    expect(matchLongestModelPattern({ '  ': 'blank' }, 'claude-4')).toBeNull();
  });
});

describe('normalizeModelPromptTemplateMap 配置解析', () => {
  it('保留合法键值并裁剪首尾空白', () => {
    const map = normalizeModelPromptTemplateMap({
      ' claude ': ' agent.system.base.claude ',
      gemini: '',
      '': 'agent.system.base',
    });
    expect(map).toEqual({ claude: 'agent.system.base.claude' });
  });

  it('非对象输入返回空映射', () => {
    expect(normalizeModelPromptTemplateMap(null)).toEqual({});
    expect(normalizeModelPromptTemplateMap(['x'])).toEqual({});
    expect(normalizeModelPromptTemplateMap('x')).toEqual({});
  });
});

describe('normalizeModelDelegationTierMap 配置解析', () => {
  it('仅保留合法档位，未知档位丢弃', () => {
    const map = normalizeModelDelegationTierMap({
      claude: 'balanced',
      'gpt-5': 'restrained',
      gemini: 'aggressive',
      ' ': 'eager',
      deepseek: 'gated',
    });
    expect(map).toEqual({
      claude: 'balanced',
      'gpt-5': 'restrained',
      deepseek: 'gated',
    });
  });
});

describe('resolveModelDelegationTier 档位生效与回退', () => {
  const tiers = { claude: 'balanced', 'gpt-5': 'restrained' } as const;

  it('模型命中时使用模型档位', () => {
    expect(resolveModelDelegationTier({ tiers, model: 'anthropic/claude-4', fallback: 'gated' })).toEqual({
      tier: 'balanced',
      pattern: 'claude',
    });
  });

  it('未知模型回退全局档位，且不产生命中指纹', () => {
    expect(resolveModelDelegationTier({ tiers, model: 'gemini-3', fallback: 'gated' })).toEqual({
      tier: 'gated',
      pattern: null,
    });
  });

  it('空模型与空配置回退全局档位', () => {
    expect(resolveModelDelegationTier({ tiers, model: undefined, fallback: 'eager' })).toEqual({
      tier: 'eager',
      pattern: null,
    });
    expect(resolveModelDelegationTier({ tiers: {}, model: 'claude-4', fallback: 'gated' })).toEqual({
      tier: 'gated',
      pattern: null,
    });
  });
});

describe('resolveModelPromptTemplate 模板覆盖与回退', () => {
  const templates = { claude: 'agent.system.base.claude' } as const;
  const defaultText = 'DEFAULT';

  it('命中且模板可用时覆盖默认文本', () => {
    const result = resolveModelPromptTemplate({
      templates,
      model: 'claude-4',
      defaultText,
      resolveText: () => 'CLAUDE',
    });
    expect(result).toEqual({
      text: 'CLAUDE',
      pattern: 'claude',
      key: 'agent.system.base.claude',
      source: 'model-template',
    });
  });

  it('未知模型回退默认文本', () => {
    const result = resolveModelPromptTemplate({
      templates,
      model: 'gemini-3',
      defaultText,
      resolveText: () => 'CLAUDE',
    });
    expect(result).toEqual({ text: defaultText, pattern: null, key: null, source: 'default' });
  });

  it('模板 key 缺失或模板为空时回退默认文本', () => {
    const missing = resolveModelPromptTemplate({
      templates,
      model: 'claude-4',
      defaultText,
      resolveText: () => null,
    });
    const empty = resolveModelPromptTemplate({
      templates,
      model: 'claude-4',
      defaultText,
      resolveText: () => '   ',
    });
    expect(missing).toEqual({ text: defaultText, pattern: null, key: null, source: 'default' });
    expect(empty).toEqual({ text: defaultText, pattern: null, key: null, source: 'default' });
  });

  it('显式默认覆盖优先于模型模板', () => {
    const result = resolveModelPromptTemplate({
      templates,
      model: 'claude-4',
      defaultText: 'EXPLICIT',
      resolveText: () => 'CLAUDE',
      explicitDefaultOverride: true,
    });
    expect(result).toEqual({ text: 'EXPLICIT', pattern: null, key: null, source: 'default' });
  });

  it('坏模板解析抛错时回退默认文本，不向上冒泡', () => {
    const result = resolveModelPromptTemplate({
      templates,
      model: 'claude-4',
      defaultText,
      resolveText: () => {
        throw new Error('invalid template');
      },
    });
    expect(result).toEqual({ text: defaultText, pattern: null, key: null, source: 'default' });
  });

  it('懒加载：只为命中的模板 key 调用解析器', () => {
    const resolvedKeys: string[] = [];
    const result = resolveModelPromptTemplate({
      templates: { claude: 'agent.system.base.claude', gemini: 'agent.system.base.gemini' },
      model: 'claude-4',
      defaultText,
      resolveText: (key) => {
        resolvedKeys.push(key);
        return 'CLAUDE';
      },
    });
    expect(result.text).toBe('CLAUDE');
    expect(resolvedKeys).toEqual(['agent.system.base.claude']);
  });

  it('未命中或显式覆盖时不触发任何模板解析', () => {
    const resolvedKeys: string[] = [];
    const resolveText = (key: string): string => {
      resolvedKeys.push(key);
      return 'TEMPLATE';
    };
    resolveModelPromptTemplate({
      templates,
      model: 'gemini-3',
      defaultText,
      resolveText,
    });
    resolveModelPromptTemplate({
      templates,
      model: 'claude-4',
      defaultText,
      resolveText,
      explicitDefaultOverride: true,
    });
    expect(resolvedKeys).toEqual([]);
  });
});

describe('parseModelPromptSettings 每模型配置解析', () => {
  it('解析合法模板与档位映射', () => {
    const settings = parseModelPromptSettings({
      modelPromptTemplates: { claude: 'agent.system.base.claude', ' ': 'x' },
      modelDelegationTiers: { claude: 'balanced', gemini: 'unknown' },
    });
    expect(settings.templates).toEqual({ claude: 'agent.system.base.claude' });
    expect(settings.tiers).toEqual({ claude: 'balanced' });
  });

  it('非对象输入与缺失字段返回空配置', () => {
    expect(parseModelPromptSettings(null)).toEqual({ templates: {}, tiers: {} });
    expect(parseModelPromptSettings({})).toEqual({ templates: {}, tiers: {} });
    expect(parseModelPromptSettings('broken')).toEqual({ templates: {}, tiers: {} });
  });

  it('优先读取 agent 子域并兼容历史 agentCustomization 键', () => {
    const agent = parseModelPromptSettings({
      modelPromptTemplates: { legacy: 'legacy.base' },
      agent: {
        modelPromptTemplates: { claude: 'custom.base' },
        modelDelegationTiers: { claude: 'balanced' },
      },
    });
    expect(agent.templates).toEqual({ claude: 'custom.base' });
    expect(agent.tiers).toEqual({ claude: 'balanced' });

    const legacy = parseModelPromptSettings({
      agentCustomization: { modelDelegationTiers: { claude: 'eager' } },
    });
    expect(legacy.tiers).toEqual({ claude: 'eager' });
  });
});

describe('applyModelDelegationTier 模型轴档位覆盖', () => {
  it('命中模型档位时覆盖传入配置，未命中保持原配置', () => {
    const persona = { delegationBias: 'restrained' as const };
    const global = { delegationBias: 'gated' as const };
    expect(applyModelDelegationTier(persona, 'eager').delegationBias).toBe('eager');
    expect(applyModelDelegationTier(global, 'balanced').delegationBias).toBe('balanced');
    expect(applyModelDelegationTier(persona, undefined)).toBe(persona);
  });
});

describe('buildModelPromptFingerprint 缓存前缀指纹', () => {
  it('同模板同档位指纹稳定', () => {
    const input = {
      templatePattern: 'claude',
      templateKey: 'agent.system.base.claude',
      delegationPattern: 'claude',
      delegationTier: 'balanced',
    };
    expect(buildModelPromptFingerprint(input)).toBe(buildModelPromptFingerprint({ ...input }));
  });

  it('切换模板或档位会改变指纹', () => {
    const base = {
      templatePattern: 'claude',
      templateKey: 'agent.system.base.claude',
      delegationPattern: 'claude',
      delegationTier: 'balanced',
    };
    const fingerprint = buildModelPromptFingerprint(base);
    expect(buildModelPromptFingerprint({ ...base, templateKey: 'agent.system.base.alt' })).not.toBe(fingerprint);
    expect(buildModelPromptFingerprint({ ...base, delegationTier: 'eager' })).not.toBe(fingerprint);
  });

  it('未命中任何规则时指纹恒定，无关模型切换不影响默认前缀', () => {
    expect(buildModelPromptFingerprint({})).toBe('\u0001\u0001\u0001');
    expect(buildModelPromptFingerprint({ templatePattern: null, templateKey: null })).toBe('\u0001\u0001\u0001');
  });
});
