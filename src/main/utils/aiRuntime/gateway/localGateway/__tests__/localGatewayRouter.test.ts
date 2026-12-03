// info 本地模型网关多供应商路由与降级单测

import type { LocalModelGatewayProviderBinding } from '../../../../../../shared/ide/localModelGateway';
import { LocalGatewayFailoverState } from '../localGatewayFailover';
import { routeWithFailover } from '../localGatewayRouter';

// info 构造供应商绑定
function makeProviders(): LocalModelGatewayProviderBinding[] {
  return [
    {
      providerId: 'high',
      providerLabel: 'High',
      priority: 1,
      models: [
        { modelId: 'glm-5', modelLabel: 'glm-5' },
        { modelId: 'qwen-max', modelLabel: 'qwen-max' },
      ],
    },
    {
      providerId: 'low',
      providerLabel: 'Low',
      priority: 2,
      models: [{ modelId: 'glm-5', modelLabel: 'glm-5' }],
    },
  ];
}

// info 当前时间基准（冷却比较使用真实时间）
const NOW = Date.now();

// info 构造 JSON 响应（测试环境无全局 Response，使用最小替身）
function json(
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => headers?.[name] ?? null },
    json: async () => body,
  } as unknown as Response;
}

// info 判定可降级响应
function isFailoverResponse(response: Response): boolean {
  return (
    response.status === 429 ||
    response.status >= 500 ||
    response.headers.get('x-yuna-upstream-error') === 'network'
  );
}

// info 路由与降级
describe('routeWithFailover', () => {
  it('rejects models outside the allow list', async () => {
    const invoke = jest.fn();
    const outcome = await routeWithFailover('unknown', {
      providers: makeProviders(),
      failoverState: new LocalGatewayFailoverState({
        errorThreshold: 3,
        cooldownMs: 60_000,
        disableProviderOnFailover: true,
      }),
      invoke,
      isFailoverResponse,
    });
    expect(outcome).toEqual({ kind: 'model_not_allowed' });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('uses the highest priority provider first', async () => {
    const invoke = jest.fn().mockResolvedValue(json(200, { ok: true }));
    const outcome = await routeWithFailover('glm-5', {
      providers: makeProviders(),
      failoverState: new LocalGatewayFailoverState({
        errorThreshold: 3,
        cooldownMs: 60_000,
        disableProviderOnFailover: true,
      }),
      invoke,
      isFailoverResponse,
    });
    expect(invoke).toHaveBeenCalledWith('high', 'glm-5');
    expect(outcome.kind).toBe('response');
  });

  it('skips cooling providers and falls back to the next priority', async () => {
    const failoverState = new LocalGatewayFailoverState({
      errorThreshold: 1,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
    failoverState.recordFailure('high', NOW);
    const invoke = jest.fn().mockResolvedValue(json(200, { ok: true }));
    const outcome = await routeWithFailover('glm-5', {
      providers: makeProviders(),
      failoverState,
      invoke,
      isFailoverResponse,
    });
    expect(invoke).toHaveBeenCalledWith('low', 'glm-5');
    expect(outcome.kind).toBe('response');
  });

  it('returns the error response until the threshold is reached', async () => {
    const failoverState = new LocalGatewayFailoverState({
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
    const invoke = jest.fn().mockResolvedValue(json(500, { error: 'boom' }));
    const outcome = await routeWithFailover('glm-5', {
      providers: makeProviders(),
      failoverState,
      invoke,
      isFailoverResponse,
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({
      kind: 'response',
      response: expect.objectContaining({ status: 500 }),
    });
    expect(failoverState.getProviderState('high').consecutiveErrors).toBe(1);
  });

  it('fails over to the next provider once the threshold is reached', async () => {
    const failoverState = new LocalGatewayFailoverState({
      errorThreshold: 1,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
    const invoke = jest
      .fn()
      .mockResolvedValueOnce(json(503, { error: 'upstream' }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const outcome = await routeWithFailover('glm-5', {
      providers: makeProviders(),
      failoverState,
      invoke,
      isFailoverResponse,
    });
    expect(invoke.mock.calls).toEqual([
      ['high', 'glm-5'],
      ['low', 'glm-5'],
    ]);
    expect(outcome.kind).toBe('response');
    expect(failoverState.isCoolingDown('high', NOW + 1)).toBe(true);
  });

  it('treats network-marked responses as failover candidates', async () => {
    const failoverState = new LocalGatewayFailoverState({
      errorThreshold: 1,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
    const invoke = jest
      .fn()
      .mockResolvedValueOnce(json(400, { error: 'network' }, { 'x-yuna-upstream-error': 'network' }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const outcome = await routeWithFailover('glm-5', {
      providers: makeProviders(),
      failoverState,
      invoke,
      isFailoverResponse,
    });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(outcome.kind).toBe('response');
  });

  it('does not fail over on client errors', async () => {
    const failoverState = new LocalGatewayFailoverState({
      errorThreshold: 1,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
    const invoke = jest.fn().mockResolvedValue(json(400, { error: 'bad request' }));
    const outcome = await routeWithFailover('glm-5', {
      providers: makeProviders(),
      failoverState,
      invoke,
      isFailoverResponse,
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(outcome.kind).toBe('response');
    expect(failoverState.isCoolingDown('high')).toBe(false);
  });

  it('returns unavailable when every candidate is cooling down', async () => {
    const failoverState = new LocalGatewayFailoverState({
      errorThreshold: 1,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    });
    failoverState.recordFailure('high', NOW);
    failoverState.recordFailure('low', NOW);
    const invoke = jest.fn();
    const outcome = await routeWithFailover('glm-5', {
      providers: makeProviders(),
      failoverState,
      invoke,
      isFailoverResponse,
    });
    expect(outcome).toEqual({ kind: 'unavailable' });
    expect(invoke).not.toHaveBeenCalled();
  });
});
