/**
 * autoThinkingPinCore 单测：线程级 auto-thinking 固定档位的路由键、持久化校验与复用判定。
 */
import {
  buildAutoThinkingRouteKey,
  normalizeAutoThinkingPin,
  shouldReuseAutoThinkingPin,
  type AutoThinkingPin,
} from '../autoThinkingPinCore';

describe('buildAutoThinkingRouteKey', () => {
  it('provider/model/protocol 任一变化都生成不同路由键', () => {
    const base = buildAutoThinkingRouteKey({
      providerKey: 'custom',
      modelId: 'deepseek-v4.1-flash',
      apiProtocol: 'openai-completions',
    });
    expect(base).not.toBe(
      buildAutoThinkingRouteKey({
        providerKey: 'other',
        modelId: 'deepseek-v4.1-flash',
        apiProtocol: 'openai-completions',
      }),
    );
    expect(base).not.toBe(
      buildAutoThinkingRouteKey({
        providerKey: 'custom',
        modelId: 'deepseek-v4.1-flash',
        apiProtocol: 'openai-responses',
      }),
    );
    expect(base).not.toBe(
      buildAutoThinkingRouteKey({
        providerKey: 'custom',
        modelId: 'glm-5.3',
        apiProtocol: 'openai-completions',
      }),
    );
    expect(base).toBe(
      buildAutoThinkingRouteKey({
        providerKey: 'custom',
        modelId: 'deepseek-v4.1-flash',
        apiProtocol: 'openai-completions',
      }),
    );
  });
});

describe('normalizeAutoThinkingPin', () => {
  it('接受合法持久化记录，兼容 JSON 往返', () => {
    const pin: AutoThinkingPin = { level: 'medium', routeKey: 'custom\u001fmodel\u001fopenai-completions' };
    expect(normalizeAutoThinkingPin(JSON.parse(JSON.stringify(pin)))).toEqual(pin);
  });

  it('拒绝非法档位、空路由键与非对象', () => {
    expect(normalizeAutoThinkingPin(null)).toBeUndefined();
    expect(normalizeAutoThinkingPin('low')).toBeUndefined();
    expect(normalizeAutoThinkingPin({ level: 'auto', routeKey: 'r' })).toBeUndefined();
    expect(normalizeAutoThinkingPin({ level: 'high', routeKey: '' })).toBeUndefined();
    expect(normalizeAutoThinkingPin({ level: 'high' })).toBeUndefined();
  });
});

describe('shouldReuseAutoThinkingPin', () => {
  const routeKey = buildAutoThinkingRouteKey({
    providerKey: 'custom',
    modelId: 'deepseek-v4.1-flash',
    apiProtocol: 'openai-completions',
  });
  const pin: AutoThinkingPin = { level: 'high', routeKey };

  it('auto 档同路由且有用户文本时复用固定档位', () => {
    expect(
      shouldReuseAutoThinkingPin({
        pin,
        routeKey,
        configuredLevel: 'auto',
        lastUserText: '继续',
        chillaxApplied: false,
      }),
    ).toBe('high');
  });

  it('显式档位、模型路由变化、无固定记录、空文本都不复用', () => {
    const base = {
      pin,
      routeKey,
      configuredLevel: 'auto',
      lastUserText: '继续',
      chillaxApplied: false,
    };
    expect(shouldReuseAutoThinkingPin({ ...base, configuredLevel: 'low' })).toBeUndefined();
    expect(
      shouldReuseAutoThinkingPin({ ...base, routeKey: buildAutoThinkingRouteKey({ providerKey: 'custom', modelId: 'glm-5.3' }) }),
    ).toBeUndefined();
    expect(shouldReuseAutoThinkingPin({ ...base, pin: undefined })).toBeUndefined();
    expect(shouldReuseAutoThinkingPin({ ...base, lastUserText: '   ' })).toBeUndefined();
  });

  it('chillax 显式降档请求不套用固定档位', () => {
    expect(
      shouldReuseAutoThinkingPin({
        pin,
        routeKey,
        configuredLevel: 'auto',
        lastUserText: 'chillax 帮我看看',
        chillaxApplied: true,
      }),
    ).toBeUndefined();
  });
});
