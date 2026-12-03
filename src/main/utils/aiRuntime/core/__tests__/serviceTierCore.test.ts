/**
 * @jest-environment node
 */
// info serviceTierCore 单元测试：族取值、设置归一、inherit、降级与成本提示

import {
  buildServiceTierByFamily,
  coerceServiceTierByFamily,
  countPremiumServiceTierRequests,
  isServiceTierForFamily,
  resolveAgentServiceTierOverride,
  resolveModelServiceTier,
  resolveServiceTierFamilyFromProtocol,
  resolveServiceTierForRequest,
  resolveSubagentServiceTier,
  serviceTierCostHint,
  serviceTierCostMultiplier,
  serviceTierCostMultiplierWithSource,
  serviceTierForAllFamilies,
  serviceTierSettingToTier,
} from '../serviceTierCore';

/** 协议 → 供应商族 */
describe('resolveServiceTierFamilyFromProtocol', () => {
  it('maps OpenAI protocols to the openai family', () => {
    expect(resolveServiceTierFamilyFromProtocol('openai-responses')).toBe('openai');
    expect(resolveServiceTierFamilyFromProtocol('openai-completions')).toBe('openai');
  });

  it('maps anthropic and google protocols', () => {
    expect(resolveServiceTierFamilyFromProtocol('anthropic-messages')).toBe('anthropic');
    expect(resolveServiceTierFamilyFromProtocol('google-gemini')).toBe('google');
  });

  it('returns undefined for protocols without a tier control plane', () => {
    expect(resolveServiceTierFamilyFromProtocol('unknown-api')).toBeUndefined();
  });
});

/** 族内合法取值 */
describe('isServiceTierForFamily', () => {
  it('accepts every value the family realizes', () => {
    expect(isServiceTierForFamily('openai', 'ultrafast')).toBe(true);
    expect(isServiceTierForFamily('openai', 'scale')).toBe(true);
    expect(isServiceTierForFamily('anthropic', 'priority')).toBe(true);
    expect(isServiceTierForFamily('google', 'flex')).toBe(true);
  });

  it('rejects values the family does not realize', () => {
    expect(isServiceTierForFamily('anthropic', 'flex')).toBe(false);
    expect(isServiceTierForFamily('anthropic', 'ultrafast')).toBe(false);
    expect(isServiceTierForFamily('google', 'scale')).toBe(false);
    expect(isServiceTierForFamily('google', 'ultrafast')).toBe(false);
    expect(isServiceTierForFamily('unknown', 'priority')).toBe(false);
    expect(isServiceTierForFamily('openai', 'none')).toBe(false);
  });
});

/** 设置值归一 */
describe('serviceTierSettingToTier', () => {
  it('returns undefined for omit sentinels', () => {
    expect(serviceTierSettingToTier('none')).toBeUndefined();
    expect(serviceTierSettingToTier('inherit')).toBeUndefined();
    expect(serviceTierSettingToTier('')).toBeUndefined();
    expect(serviceTierSettingToTier(undefined)).toBeUndefined();
  });

  it('keeps concrete tier values including auto', () => {
    expect(serviceTierSettingToTier('priority')).toBe('priority');
    expect(serviceTierSettingToTier(' ultrafast ')).toBe('ultrafast');
    expect(serviceTierSettingToTier('auto')).toBe('auto');
  });
});

/** 按族组装与广播 */
describe('buildServiceTierByFamily / serviceTierForAllFamilies', () => {
  it('drops unsupported family values', () => {
    expect(
      buildServiceTierByFamily({ openai: 'flex', anthropic: 'flex', google: 'priority' }),
    ).toEqual({ openai: 'flex', google: 'priority' });
  });

  it('broadcasts a tier and clamps per family', () => {
    expect(serviceTierForAllFamilies('priority')).toEqual({
      openai: 'priority',
      anthropic: 'priority',
      google: 'priority',
    });
    expect(serviceTierForAllFamilies('flex')).toEqual({ openai: 'flex', google: 'flex' });
    expect(serviceTierForAllFamilies('ultrafast')).toEqual({ openai: 'ultrafast' });
    expect(serviceTierForAllFamilies(undefined)).toEqual({});
  });
});

/** 子代理 / 顾问 / agent 覆盖 */
describe('inherit resolution', () => {
  it('inherit defers to the live per-family map', () => {
    const inherited = { openai: 'flex', google: 'priority' } as const;
    expect(resolveSubagentServiceTier('inherit', inherited)).toBe(inherited);
  });

  it('concrete subagent tier broadcasts and clamps', () => {
    expect(resolveSubagentServiceTier('priority', { openai: 'flex' })).toEqual({
      openai: 'priority',
      anthropic: 'priority',
      google: 'priority',
    });
    expect(resolveSubagentServiceTier('none', { openai: 'flex' })).toEqual({});
  });

  it('agent override scopes to the model family only', () => {
    expect(resolveAgentServiceTierOverride('priority', 'google', {})).toEqual({
      google: 'priority',
    });
    expect(resolveAgentServiceTierOverride('ultrafast', 'google', {})).toEqual({});
    expect(resolveAgentServiceTierOverride('inherit', 'google', { openai: 'flex' })).toEqual({
      openai: 'flex',
    });
  });

  it('resolves the model family entry', () => {
    expect(resolveModelServiceTier({ openai: 'priority', google: 'flex' }, 'google')).toBe(
      'flex',
    );
    expect(resolveModelServiceTier({ openai: 'priority' }, 'google')).toBeUndefined();
    expect(resolveModelServiceTier(undefined, 'openai')).toBeUndefined();
  });
});

/** 旧标量与对象归一 */
describe('coerceServiceTierByFamily', () => {
  it('migrates legacy scalar values', () => {
    expect(coerceServiceTierByFamily('priority')).toEqual({
      openai: 'priority',
      anthropic: 'priority',
      google: 'priority',
    });
    expect(coerceServiceTierByFamily('openai-only')).toEqual({ openai: 'priority' });
    expect(coerceServiceTierByFamily('claude-only')).toEqual({ anthropic: 'priority' });
    expect(coerceServiceTierByFamily('none')).toBeUndefined();
    expect(coerceServiceTierByFamily(null)).toBeUndefined();
  });

  it('passes a per-family map through and drops invalid entries', () => {
    expect(coerceServiceTierByFamily({ openai: 'priority', google: 'flex' })).toEqual({
      openai: 'priority',
      google: 'flex',
    });
    expect(coerceServiceTierByFamily({ openai: 'bogus' })).toBeUndefined();
  });
});

/** 成本提示 */
describe('service tier cost hints', () => {
  it('maps tiers to multipliers and premium counts', () => {
    expect(serviceTierCostMultiplier('flex')).toBe(0.5);
    expect(serviceTierCostMultiplier('priority')).toBe(2);
    expect(serviceTierCostMultiplier('ultrafast')).toBe(6);
    expect(serviceTierCostMultiplier('default')).toBe(1);
    expect(countPremiumServiceTierRequests('priority')).toBe(1);
    expect(countPremiumServiceTierRequests('ultrafast')).toBe(1);
    expect(countPremiumServiceTierRequests('flex')).toBe(0);
  });

  it('produces a readable hint', () => {
    expect(serviceTierCostHint('flex')).toMatchObject({ multiplier: 0.5, premiumRequests: 0 });
    expect(serviceTierCostHint('ultrafast').label).toContain('6');
  });
});

/** 请求级降级 */
describe('resolveServiceTierForRequest', () => {
  it('omits unset, none, inherit and auto without degrading', () => {
    expect(resolveServiceTierForRequest({ family: 'openai' })).toMatchObject({
      omittedReason: 'none',
      degraded: false,
    });
    expect(resolveServiceTierForRequest({ family: 'openai', requested: 'none' })).toMatchObject({
      omittedReason: 'none',
      degraded: false,
    });
    expect(resolveServiceTierForRequest({ family: 'openai', requested: 'inherit' })).toMatchObject({
      omittedReason: 'inherit',
      degraded: false,
    });
    expect(resolveServiceTierForRequest({ family: 'openai', requested: 'auto' })).toMatchObject({
      omittedReason: 'auto',
      degraded: false,
    });
  });

  it('passes through a tier the family realizes', () => {
    expect(resolveServiceTierForRequest({ family: 'openai', requested: 'flex' })).toEqual({
      tier: 'flex',
      degraded: false,
      costMultiplier: 0.5,
      premiumRequests: 0,
    });
  });

  it('degrades to omission when the family does not realize the tier', () => {
    expect(
      resolveServiceTierForRequest({ family: 'google', requested: 'scale' }),
    ).toMatchObject({ omittedReason: 'family-unsupported', degraded: true });
    expect(
      resolveServiceTierForRequest({ family: 'anthropic', requested: 'ultrafast' }),
    ).toMatchObject({ omittedReason: 'family-unsupported', degraded: true });
  });

  it('degrades ultrafast when discovery omits it', () => {
    expect(
      resolveServiceTierForRequest({
        family: 'openai',
        requested: 'ultrafast',
        advertisedTiers: ['priority'],
      }),
    ).toMatchObject({ omittedReason: 'not-advertised', degraded: true });
    expect(
      resolveServiceTierForRequest({
        family: 'openai',
        requested: 'ultrafast',
        advertisedTiers: ['ultrafast'],
      }),
    ).toMatchObject({ tier: 'ultrafast', degraded: false });
  });

  it('treats an empty advertised list as unreported', () => {
    expect(
      resolveServiceTierForRequest({
        family: 'openai',
        requested: 'ultrafast',
        advertisedTiers: [],
      }),
    ).toMatchObject({ tier: 'ultrafast' });
  });
});

/** 目录成本倍率覆盖 */
describe('service tier cost overrides', () => {
  it('目录覆盖优先于 API 默认倍率', () => {
    expect(serviceTierCostMultiplierWithSource('flex', { overrides: { flex: 0.4 } })).toBe(0.4);
    expect(serviceTierCostMultiplierWithSource('priority', { overrides: { priority: 1.5 } })).toBe(1.5);
    expect(serviceTierCostMultiplierWithSource('ultrafast', { overrides: { ultrafast: 4 } })).toBe(4);
  });

  it('缺失或非法覆盖回退 API 默认倍率', () => {
    expect(serviceTierCostMultiplierWithSource('priority')).toBe(2);
    expect(serviceTierCostMultiplierWithSource('priority', { overrides: {} })).toBe(2);
    expect(serviceTierCostMultiplierWithSource('priority', { overrides: { priority: -1 } })).toBe(2);
    expect(
      serviceTierCostMultiplierWithSource('priority', { overrides: { priority: Number.NaN } }),
    ).toBe(2);
    expect(serviceTierCostMultiplierWithSource('default', { overrides: { priority: 5 } })).toBe(1);
  });

  it('请求决策与提示读取目录覆盖', () => {
    expect(
      resolveServiceTierForRequest({
        family: 'openai',
        requested: 'flex',
        serviceTierCost: { flex: 0.4 },
      }),
    ).toMatchObject({ tier: 'flex', costMultiplier: 0.4 });
    expect(serviceTierCostHint('priority', { overrides: { priority: 1.5 } })).toMatchObject({
      multiplier: 1.5,
    });
  });
});
