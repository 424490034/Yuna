/**
 * @jest-environment node
 */
// info 思考能力双向结构单测：旧单形回填 / 校验 / 新鲜度 / 合并（partial 不覆盖完整）
import {
  freshThinkingCapability,
  isThinkingDisableCapability,
  isThinkingEnableCapability,
  isThinkingHalfFresh,
  mergeThinkingCapability,
  normalizeThinkingCapability,
  type ThinkingCapability,
  type ThinkingDisableCapability,
  type ThinkingEnableCapability,
} from '../thinkingCapabilityCore';

const NOW = 1_700_000_000_000;

// info 构造开启方向能力
function enableCapability(overrides?: Partial<ThinkingEnableCapability>): ThinkingEnableCapability {
  return {
    checkedAt: NOW,
    format: 'openai',
    efforts: ['low', 'high'],
    observed: true,
    attempts: [{ format: 'openai', effort: 'high', accepted: true, observed: true }],
    ...overrides,
  };
}

// info 构造关闭方向能力
function disableCapability(
  overrides?: Partial<ThinkingDisableCapability>,
): ThinkingDisableCapability {
  return {
    checkedAt: NOW,
    mode: 'none-effort',
    attempts: [{ mode: 'none-effort', accepted: true, observed: false }],
    ...overrides,
  };
}

describe('normalizeThinkingCapability', () => {
  it('旧单形（仅开启方向字段）回填为 { enable }', () => {
    const legacy = enableCapability();
    expect(normalizeThinkingCapability(legacy)).toEqual({ enable: legacy });
  });

  it('双向形状原样返回', () => {
    const capability = { enable: enableCapability(), disable: disableCapability() };
    expect(normalizeThinkingCapability(capability)).toEqual(capability);
  });

  it('非法值与非对象返回 undefined', () => {
    expect(normalizeThinkingCapability(null)).toBeUndefined();
    expect(normalizeThinkingCapability({})).toBeUndefined();
    expect(normalizeThinkingCapability({ enable: { bad: true } })).toBeUndefined();
  });
});

describe('方向能力校验', () => {
  it('none 方言要求档位为空，其余要求非空', () => {
    expect(isThinkingEnableCapability(enableCapability({ format: 'none', efforts: [] }))).toBe(true);
    expect(isThinkingEnableCapability(enableCapability({ format: 'none' }))).toBe(false);
    expect(isThinkingEnableCapability(enableCapability({ efforts: [] }))).toBe(false);
  });

  it('observed 必须基于 accepted', () => {
    expect(
      isThinkingDisableCapability(
        disableCapability({
          attempts: [{ mode: 'none-effort', accepted: false, observed: true }],
        }),
      ),
    ).toBe(false);
    expect(isThinkingDisableCapability(disableCapability())).toBe(true);
  });

  it('mode 支持 none 表示未学到可用编码', () => {
    expect(isThinkingDisableCapability(disableCapability({ mode: 'none', attempts: [] }))).toBe(
      true,
    );
  });
});

describe('isThinkingHalfFresh', () => {
  it('partial 仅 30 分钟窗口', () => {
    expect(isThinkingHalfFresh({ checkedAt: NOW, partial: true }, false, NOW + 29 * 60 * 1000)).toBe(
      true,
    );
    expect(isThinkingHalfFresh({ checkedAt: NOW, partial: true }, false, NOW + 31 * 60 * 1000)).toBe(
      false,
    );
  });

  it('落到 none 一天后复核，稳定结果 30 天', () => {
    expect(isThinkingHalfFresh({ checkedAt: NOW }, true, NOW + 23 * 60 * 60 * 1000)).toBe(true);
    expect(isThinkingHalfFresh({ checkedAt: NOW }, true, NOW + 25 * 60 * 60 * 1000)).toBe(false);
    expect(isThinkingHalfFresh({ checkedAt: NOW }, false, NOW + 29 * 24 * 60 * 60 * 1000)).toBe(
      true,
    );
  });
});

describe('freshThinkingCapability', () => {
  it('仅保留仍有效的方向', () => {
    const stale: ThinkingCapability = {
      enable: enableCapability({ checkedAt: NOW - 40 * 24 * 60 * 60 * 1000 }),
      disable: disableCapability(),
    };
    expect(freshThinkingCapability(stale, NOW)).toEqual({ disable: stale.disable });
  });

  it('两半都失效返回 undefined', () => {
    const stale: ThinkingCapability = {
      enable: enableCapability({ checkedAt: NOW - 40 * 24 * 60 * 60 * 1000 }),
    };
    expect(freshThinkingCapability(stale, NOW)).toBeUndefined();
  });
});

describe('mergeThinkingCapability', () => {
  it('partial 证据不覆盖完整证据', () => {
    const stored: ThinkingCapability = { disable: disableCapability() };
    const incoming: ThinkingCapability = {
      disable: disableCapability({ mode: 'none', partial: true }),
    };
    expect(mergeThinkingCapability(stored, incoming)).toEqual(stored);
  });

  it('省略的方向保留既有值', () => {
    const stored: ThinkingCapability = {
      enable: enableCapability(),
      disable: disableCapability(),
    };
    const merged = mergeThinkingCapability(stored, { disable: disableCapability({ mode: 'omit' }) });
    expect(merged.enable).toEqual(stored.enable);
    expect(merged.disable?.mode).toBe('omit');
  });

  it('新完整证据覆盖旧 partial 证据', () => {
    const stored: ThinkingCapability = {
      disable: disableCapability({ mode: 'none', partial: true }),
    };
    const incoming: ThinkingCapability = { disable: disableCapability({ mode: 'omit' }) };
    expect(mergeThinkingCapability(stored, incoming).disable?.mode).toBe('omit');
  });
});
