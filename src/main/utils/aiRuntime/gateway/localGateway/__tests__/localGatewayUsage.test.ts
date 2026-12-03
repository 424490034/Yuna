// info 本地模型网关用量落账映射单测

import { buildLocalGatewayUsageEvent } from '../localGatewayUsage';

// info 构造完整用量
function makeUsage(patch: Partial<Parameters<typeof buildLocalGatewayUsageEvent>[0]['usage']> = {}) {
  return {
    inputTokens: 100,
    outputTokens: 20,
    totalTokens: 120,
    cachedTokens: 30,
    cachedWriteTokens: 10,
    reasoningTokens: 0,
    ...patch,
  };
}

// info 用量映射
describe('buildLocalGatewayUsageEvent', () => {
  it('maps successful usage into a local gateway event', () => {
    const event = buildLocalGatewayUsageEvent({
      gatewayId: 'lmg-1',
      gatewayName: '测试网关',
      providerId: 'provider-a',
      modelId: 'glm-5',
      usage: makeUsage(),
      at: 1_000,
    });
    expect(event).toMatchObject({
      at: 1_000,
      modelId: 'glm-5',
      providerId: 'provider-a',
      purpose: 'local-gateway',
      mode: 'local-gateway',
      gatewayId: 'lmg-1',
      gatewayName: '测试网关',
      input: 100,
      output: 20,
      cacheRead: 30,
      cacheWrite: 10,
    });
    expect(event?.usageKey?.startsWith('lgw:lmg-1:')).toBe(true);
  });

  it('skips zero-usage events', () => {
    expect(
      buildLocalGatewayUsageEvent({
        gatewayId: 'lmg-1',
        gatewayName: '测试网关',
        providerId: 'provider-a',
        modelId: 'glm-5',
        usage: makeUsage({
          inputTokens: 0,
          outputTokens: 0,
          cachedTokens: 0,
          cachedWriteTokens: 0,
          totalTokens: 0,
        }),
      }),
    ).toBeNull();
  });
});
