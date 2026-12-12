/**
 * @jest-environment node
 */
// info 思考阶梯映射层单测：开放档位归一 / 可用集 / 钳制 / wire 路由 / 未验证降级

import {
  THINKING_EFFORT_ORDER,
  THINKING_PERSISTENT_EFFORT,
  bridgeGlobalThinkingLevel,
  clampThinkingEffort,
  defaultSupportedEffort,
  getSupportedEfforts,
  getSupportedStandardEfforts,
  isPersistentThinkingEffort,
  normalizeThinkingEfforts,
  resolveWireModelId,
  withoutUnverifiedThinking,
  type ThinkingLadderConfig,
} from '../thinkingLadderCore';

describe('normalizeThinkingEfforts', () => {
  it('统一大小写与别名并丢弃关闭标记', () => {
    expect(
      normalizeThinkingEfforts(['HIGH', 'low', 'medium', 'high', 'extra-high', 'off', 'none', 'auto']),
    ).toEqual(['low', 'medium', 'high', 'xhigh']);
  });

  it('未知档位保序追加在规范档位之后', () => {
    expect(normalizeThinkingEfforts(['turbo', 'low', 'HIGH'])).toEqual(['low', 'high', 'turbo']);
  });

  it('空数组与非字符串项安全丢弃', () => {
    expect(normalizeThinkingEfforts([])).toEqual([]);
    expect(normalizeThinkingEfforts(['', '  ', 'low'])).toEqual(['low']);
  });
});

describe('getSupportedEfforts', () => {
  const ladder: ThinkingLadderConfig = { mode: 'effort', efforts: ['low', 'high'] };

  it('推理模型返回阶梯档位', () => {
    expect(getSupportedEfforts(ladder, true)).toEqual(['low', 'high']);
  });

  it('非推理模型与缺失阶梯返回空集', () => {
    expect(getSupportedEfforts(ladder, false)).toEqual([]);
    expect(getSupportedEfforts(undefined, true)).toEqual([]);
  });
});

describe('persistent 长程思考模式', () => {
  const ladder: ThinkingLadderConfig = {
    mode: 'effort',
    efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'persistent'],
  };

  it('persistent 保留在可用集但被标准深度集剔除', () => {
    expect(getSupportedEfforts(ladder, true)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
      'persistent',
    ]);
    expect(getSupportedStandardEfforts(ladder, true)).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
    expect(isPersistentThinkingEffort('persistent')).toBe(true);
    expect(isPersistentThinkingEffort('high')).toBe(false);
    expect(THINKING_PERSISTENT_EFFORT).toBe('persistent');
  });

  it('请求 persistent 且模型支持时原样返回', () => {
    expect(clampThinkingEffort(ladder, true, 'persistent')).toBe('persistent');
  });

  it('模型不支持 persistent 时只回退声明的默认档', () => {
    const withoutPersistent: ThinkingLadderConfig = {
      mode: 'effort',
      efforts: ['low', 'high'],
      defaultLevel: 'high',
    };
    expect(clampThinkingEffort(withoutPersistent, true, 'persistent')).toBe('high');
    expect(
      clampThinkingEffort({ mode: 'effort', efforts: ['low', 'high'] }, true, 'persistent'),
    ).toBeUndefined();
  });

  it('深度降档绝不把 persistent 当作目标', () => {
    // info 请求 xhigh 时标准档位最高 high，应钳到 high 而非 persistent
    expect(clampThinkingEffort(ladder, true, 'xhigh')).toBe('xhigh');
    const noXhigh: ThinkingLadderConfig = {
      mode: 'effort',
      efforts: ['low', 'persistent'],
    };
    expect(clampThinkingEffort(noXhigh, true, 'xhigh')).toBe('low');
    // info 仅 persistent 时没有可钳制的标准深度
    expect(clampThinkingEffort({ mode: 'effort', efforts: ['persistent'] }, true, 'high')).toBeUndefined();
  });
});

describe('clampThinkingEffort', () => {
  const ladder: ThinkingLadderConfig = {
    mode: 'effort',
    efforts: ['minimal', 'low', 'medium', 'high'],
  };

  it('直接命中已提供档位', () => {
    expect(clampThinkingEffort(ladder, true, 'medium')).toBe('medium');
  });

  it('未提供档位向下钳制到最近低档', () => {
    expect(clampThinkingEffort(ladder, true, 'xhigh')).toBe('high');
  });

  it('未知档位回退最低档', () => {
    expect(clampThinkingEffort(ladder, true, 'turbo')).toBe('minimal');
  });

  it('关闭思考返回 undefined；强制思考模型回退默认档', () => {
    expect(clampThinkingEffort(ladder, true, 'off')).toBeUndefined();
    expect(clampThinkingEffort({ ...ladder, requiresEffort: true }, true, 'off')).toBe('minimal');
  });

  it('非推理模型恒返回 undefined', () => {
    expect(clampThinkingEffort(ladder, false, 'high')).toBeUndefined();
  });

  it('effortMap 可把未提供档位映射到已提供档位', () => {
    const mapped: ThinkingLadderConfig = {
      mode: 'effort',
      efforts: ['low', 'high'],
      effortMap: { medium: 'high' },
    };
    expect(clampThinkingEffort(mapped, true, 'medium')).toBe('high');
  });

  it('effortMap 形成回路时仍按向下钳制', () => {
    const chained: ThinkingLadderConfig = {
      mode: 'effort',
      efforts: ['low', 'high'],
      effortMap: { medium: 'high', high: 'low' },
    };
    expect(clampThinkingEffort(chained, true, 'medium')).toBe('low');
  });
});

describe('defaultSupportedEffort', () => {
  it('优先声明的默认档位', () => {
    expect(
      defaultSupportedEffort({ mode: 'effort', efforts: ['high', 'low'], defaultLevel: 'high' }),
    ).toBe('high');
  });

  it('未声明默认档位时取规范顺序最低档', () => {
    expect(defaultSupportedEffort({ mode: 'effort', efforts: ['high', 'low'] })).toBe('low');
  });

  it('缺失阶梯返回 undefined', () => {
    expect(defaultSupportedEffort(undefined)).toBeUndefined();
  });

  it('仅 persistent 时默认深度为 undefined', () => {
    expect(defaultSupportedEffort({ mode: 'effort', efforts: ['persistent'] })).toBeUndefined();
  });
});

describe('resolveWireModelId', () => {
  const ladder: ThinkingLadderConfig = {
    mode: 'effort',
    efforts: ['low', 'high'],
    effortRouting: { high: 'wire-high', off: 'wire-off' },
  };

  it('命中档位路由', () => {
    expect(resolveWireModelId({ ladder, requestModelId: 'default-wire', modelId: 'm1' }, 'high')).toBe(
      'wire-high',
    );
  });

  it('关闭思考走 off 路由', () => {
    expect(resolveWireModelId({ ladder, requestModelId: 'default-wire', modelId: 'm1' }, 'off')).toBe(
      'wire-off',
    );
  });

  it('未命中路由回退请求模型 id，再回退模型 id', () => {
    expect(resolveWireModelId({ ladder, requestModelId: 'default-wire', modelId: 'm1' }, 'low')).toBe(
      'default-wire',
    );
    expect(resolveWireModelId({ ladder, modelId: 'm1' }, 'low')).toBe('m1');
    expect(resolveWireModelId({ ladder: undefined, modelId: 'm1' }, undefined)).toBe('m1');
  });
});

describe('withoutUnverifiedThinking', () => {
  it('未验证阶梯剥离 thinking 并关闭推理', () => {
    const model = {
      reasoning: true,
      thinking: { mode: 'effort', efforts: ['low'], unverified: true } as ThinkingLadderConfig,
    };
    expect(withoutUnverifiedThinking(model)).toEqual({ reasoning: false });
  });

  it('已验证阶梯原样返回', () => {
    const model = {
      reasoning: true,
      thinking: { mode: 'effort', efforts: ['low'] } as ThinkingLadderConfig,
    };
    expect(withoutUnverifiedThinking(model)).toBe(model);
  });
});

describe('bridgeGlobalThinkingLevel', () => {
  it('auto/off 透传，max 直接映射，别名归一', () => {
    expect(bridgeGlobalThinkingLevel('auto')).toBe('auto');
    expect(bridgeGlobalThinkingLevel('off')).toBe('off');
    expect(bridgeGlobalThinkingLevel('max')).toBe('max');
    expect(bridgeGlobalThinkingLevel('extra-high')).toBe('xhigh');
  });

  it('规范顺序常量覆盖最小到最大', () => {
    expect(THINKING_EFFORT_ORDER).toEqual(['minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
  });
});
