/**
 * modelPromptAssembly 测试：默认提示回退、未知模型回退、模板/档位命中与缓存指纹稳定。
 */

import { resolveModelPromptPlan } from '../modelPromptAssembly';
import type { ModelPromptSettings } from '../modelPromptCore';

/** 空配置（默认模型行为基线） */
const EMPTY_SETTINGS: ModelPromptSettings = { templates: {}, tiers: {} };

/** 不应被调用的目录解析器 */
function failResolveText(): string | null {
  throw new Error('模板解析器不应被调用');
}

describe('resolveModelPromptPlan 默认与回退', () => {
  it('无规则时保持默认提示且委派沿用全局档位', () => {
    const plan = resolveModelPromptPlan({
      settings: EMPTY_SETTINGS,
      model: 'openai/gpt-5',
      defaultText: 'DEFAULT',
      resolveText: failResolveText,
    });
    expect(plan.template).toEqual({ text: 'DEFAULT', pattern: null, key: null, source: 'default' });
    expect(plan.delegation).toBeNull();
    expect(plan.fingerprint).toBe('\u0001\u0001\u0001');
  });

  it('未知模型回退默认提示，不产生模板或档位命中', () => {
    const plan = resolveModelPromptPlan({
      settings: {
        templates: { claude: 'agent.system.base.claude' },
        tiers: { claude: 'balanced' },
      },
      model: 'gemini-3',
      defaultText: 'DEFAULT',
      resolveText: failResolveText,
    });
    expect(plan.template).toEqual({ text: 'DEFAULT', pattern: null, key: null, source: 'default' });
    expect(plan.delegation).toBeNull();
    expect(plan.fingerprint).toBe('\u0001\u0001\u0001');
  });

  it('空模型与空配置一律回退默认', () => {
    const plan = resolveModelPromptPlan({
      settings: EMPTY_SETTINGS,
      model: undefined,
      defaultText: 'DEFAULT',
      resolveText: failResolveText,
    });
    expect(plan.template.text).toBe('DEFAULT');
    expect(plan.delegation).toBeNull();
  });
});

describe('resolveModelPromptPlan 命中生效', () => {
  it('模型命中模板与委派档位', () => {
    const plan = resolveModelPromptPlan({
      settings: {
        templates: { claude: 'agent.system.base.claude' },
        tiers: { claude: 'balanced' },
      },
      model: 'Anthropic/Claude-4',
      defaultText: 'DEFAULT',
      resolveText: () => 'CLAUDE',
    });
    expect(plan.template).toEqual({
      text: 'CLAUDE',
      pattern: 'claude',
      key: 'agent.system.base.claude',
      source: 'model-template',
    });
    expect(plan.delegation).toEqual({ pattern: 'claude', tier: 'balanced' });
    expect(plan.fingerprint).toBe('claude\u0001agent.system.base.claude\u0001claude\u0001balanced');
  });

  it('最长模型模式优先', () => {
    const plan = resolveModelPromptPlan({
      settings: {
        templates: { claude: 'short', 'anthropic/claude-sonnet': 'long' },
        tiers: {},
      },
      model: 'Anthropic/Claude-Sonnet-4',
      defaultText: 'DEFAULT',
      resolveText: (key) => (key === 'long' ? 'LONG' : 'SHORT'),
    });
    expect(plan.template.text).toBe('LONG');
    expect(plan.template.pattern).toBe('anthropic/claude-sonnet');
  });

  it('模板 key 缺失或文本为空时回退默认，但档位仍生效', () => {
    const missing = resolveModelPromptPlan({
      settings: { templates: { claude: 'missing' }, tiers: { claude: 'eager' } },
      model: 'claude-4',
      defaultText: 'DEFAULT',
      resolveText: () => null,
    });
    const blank = resolveModelPromptPlan({
      settings: { templates: { claude: 'blank' }, tiers: { claude: 'eager' } },
      model: 'claude-4',
      defaultText: 'DEFAULT',
      resolveText: () => '   ',
    });
    expect(missing.template.text).toBe('DEFAULT');
    expect(missing.delegation).toEqual({ pattern: 'claude', tier: 'eager' });
    expect(missing.fingerprint).toBe('\u0001\u0001claude\u0001eager');
    expect(blank.template.text).toBe('DEFAULT');
    expect(blank.fingerprint).toBe('\u0001\u0001claude\u0001eager');
  });

  it('显式默认覆盖优先于模型模板', () => {
    const plan = resolveModelPromptPlan({
      settings: { templates: { claude: 'agent.system.base.claude' }, tiers: {} },
      model: 'claude-4',
      defaultText: 'EXPLICIT',
      resolveText: () => 'CLAUDE',
      explicitDefaultOverride: true,
    });
    expect(plan.template).toEqual({ text: 'EXPLICIT', pattern: null, key: null, source: 'default' });
    expect(plan.fingerprint).toBe('\u0001\u0001\u0001');
  });

  it('坏模板解析抛错时回退默认提示且档位仍生效', () => {
    const plan = resolveModelPromptPlan({
      settings: { templates: { claude: 'broken' }, tiers: { claude: 'eager' } },
      model: 'claude-4',
      defaultText: 'DEFAULT',
      resolveText: () => {
        throw new Error('invalid template');
      },
    });
    expect(plan.template).toEqual({ text: 'DEFAULT', pattern: null, key: null, source: 'default' });
    expect(plan.delegation).toEqual({ pattern: 'claude', tier: 'eager' });
    expect(plan.fingerprint).toBe('\u0001\u0001claude\u0001eager');
  });
});

describe('resolveModelPromptPlan 缓存前缀稳定', () => {
  it('其他模型的模板变更不改变当前默认模型指纹', () => {
    const before = resolveModelPromptPlan({
      settings: EMPTY_SETTINGS,
      model: 'gemini-3',
      defaultText: 'DEFAULT',
      resolveText: failResolveText,
    });
    const after = resolveModelPromptPlan({
      settings: { templates: { claude: 'agent.system.base.claude' }, tiers: { claude: 'balanced' } },
      model: 'gemini-3',
      defaultText: 'DEFAULT',
      resolveText: failResolveText,
    });
    expect(after.fingerprint).toBe(before.fingerprint);
    expect(after.template.text).toBe(before.template.text);
  });

  it('当前模型规则变更会改变指纹，便于新轮重建', () => {
    const before = resolveModelPromptPlan({
      settings: EMPTY_SETTINGS,
      model: 'claude-4',
      defaultText: 'DEFAULT',
      resolveText: failResolveText,
    });
    const after = resolveModelPromptPlan({
      settings: { templates: { claude: 'agent.system.base.claude' }, tiers: {} },
      model: 'claude-4',
      defaultText: 'DEFAULT',
      resolveText: () => 'CLAUDE',
    });
    expect(after.fingerprint).not.toBe(before.fingerprint);
  });
});
