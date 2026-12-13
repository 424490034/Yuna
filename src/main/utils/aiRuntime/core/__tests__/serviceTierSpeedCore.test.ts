/**
 * @jest-environment node
 */
// info serviceTierSpeedCore 单元测试：速度解析、能力判定、ultrafast 降级与错误提示

import {
  MODEL_SPEED_TIERS,
  MODEL_SPEEDS,
  modelSpeedError,
  parseModelSpeed,
  realizesServiceTierSetting,
  resolveModelSpeedTier,
  supportedModelSpeeds,
  type ModelSpeedCapability,
} from '../serviceTierSpeedCore';

/** 构造能力对象 */
function capability(partial: ModelSpeedCapability): ModelSpeedCapability {
  return partial;
}

describe('parseModelSpeed', () => {
  it('精确匹配四个速度', () => {
    expect(parseModelSpeed('fast')).toBe('fast');
    expect(parseModelSpeed('ultrafast')).toBe('ultrafast');
    expect(parseModelSpeed('slow')).toBe('slow');
    expect(parseModelSpeed('std')).toBe('std');
  });

  it('接受两字符以上无歧义前缀并裁剪空白', () => {
    expect(parseModelSpeed(' fa ')).toBe('fast');
    expect(parseModelSpeed('ult')).toBe('ultrafast');
    expect(parseModelSpeed('sl')).toBe('slow');
  });

  it('拒绝单字符、歧义前缀与未知值', () => {
    expect(parseModelSpeed('f')).toBeUndefined();
    expect(parseModelSpeed('s')).toBeUndefined();
    expect(parseModelSpeed('xyz')).toBeUndefined();
  });
});

describe('MODEL_SPEED_TIERS', () => {
  it('速度映射到服务等级设置', () => {
    expect(MODEL_SPEED_TIERS.fast).toBe('priority');
    expect(MODEL_SPEED_TIERS.ultrafast).toBe('ultrafast');
    expect(MODEL_SPEED_TIERS.slow).toBe('flex');
    expect(MODEL_SPEED_TIERS.std).toBe('none');
    expect(MODEL_SPEEDS).toEqual(['fast', 'ultrafast', 'slow', 'std']);
  });
});

describe('realizesServiceTierSetting', () => {
  it('无供应商族时任何具体等级都为 false', () => {
    expect(realizesServiceTierSetting('priority', capability({}))).toBe(false);
    expect(realizesServiceTierSetting('none', capability({}))).toBe(false);
  });

  it('none 在有族时视为可通过（省略字段）', () => {
    expect(realizesServiceTierSetting('none', capability({ family: 'openai' }))).toBe(true);
  });

  it('openai 族实现 priority / flex / ultrafast', () => {
    const cap = capability({ family: 'openai', modelSupportsUltrafast: true });
    expect(realizesServiceTierSetting('priority', cap)).toBe(true);
    expect(realizesServiceTierSetting('flex', cap)).toBe(true);
    expect(realizesServiceTierSetting('ultrafast', cap)).toBe(true);
  });

  it('anthropic 族不实现 flex / ultrafast', () => {
    const cap = capability({ family: 'anthropic' });
    expect(realizesServiceTierSetting('flex', cap)).toBe(false);
    expect(realizesServiceTierSetting('priority', cap)).toBe(true);
    expect(realizesServiceTierSetting('ultrafast', cap)).toBe(false);
  });

  it('端点声明未列 ultrafast 时 openai 族经 priority 回退通过', () => {
    const cap = capability({ family: 'openai', advertisedTiers: ['priority'] });
    expect(realizesServiceTierSetting('ultrafast', cap)).toBe(true);
  });
});

describe('supportedModelSpeeds', () => {
  it('anthropic 族支持 fast/std，不支持 ultrafast/slow', () => {
    expect(supportedModelSpeeds(capability({ family: 'anthropic' }))).toEqual(['fast', 'std']);
  });

  it('google 族支持 fast/slow/std，不支持 ultrafast', () => {
    expect(supportedModelSpeeds(capability({ family: 'google' }))).toEqual([
      'fast',
      'slow',
      'std',
    ]);
  });

  it('openai 族仅实现 priority 时仍支持 ultrafast（回退降级）', () => {
    expect(
      supportedModelSpeeds(capability({ family: 'openai', modelSupportsUltrafast: false })),
    ).toEqual(['fast', 'ultrafast', 'slow', 'std']);
  });

  it('无族时无可用速度', () => {
    expect(supportedModelSpeeds(capability({}))).toEqual([]);
  });
});

describe('resolveModelSpeedTier', () => {
  it('openai 仅实现 priority 时 ultrafast 降级为 priority', () => {
    const result = resolveModelSpeedTier(
      capability({ family: 'openai', modelSupportsUltrafast: false }),
      'ultrafast',
    );
    expect(result.setting).toBe('ultrafast');
    expect(result.tier).toBe('priority');
    expect(result.downgraded).toBe(true);
  });

  it('ultrafast 在真正实现时保持 ultrafast', () => {
    const result = resolveModelSpeedTier(
      capability({ family: 'openai', modelSupportsUltrafast: true }),
      'ultrafast',
    );
    expect(result.tier).toBe('ultrafast');
    expect(result.downgraded).toBe(false);
  });

  it('fast 解析为 priority，std 清空等级', () => {
    const cap = capability({ family: 'openai' });
    expect(resolveModelSpeedTier(cap, 'fast')).toMatchObject({ tier: 'priority', downgraded: false });
    expect(resolveModelSpeedTier(cap, 'std')).toMatchObject({ tier: undefined, downgraded: false });
  });

  it('族不支持的速度返回空等级', () => {
    const result = resolveModelSpeedTier(capability({ family: 'anthropic' }), 'slow');
    expect(result.tier).toBeUndefined();
    expect(result.downgraded).toBe(false);
  });
});

describe('modelSpeedError', () => {
  it('支持时无错误、不支持时给出提示', () => {
    expect(modelSpeedError(capability({ family: 'openai' }), 'fast')).toBeUndefined();
    expect(modelSpeedError(capability({ family: 'anthropic' }), 'slow')).toContain('slow');
  });
});
