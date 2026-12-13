import {
  concludeEndpointProbe,
  detectEndpointType,
  endpointProbePlan,
  endpointRootUrl,
  type EndpointObservation,
  type EndpointObservations,
} from '../endpointDetectionCore';
import { probeEndpointType, type EndpointFetch } from '../endpointProbeCore';
import {
  clearEndpointTypeDetectionCache,
  readEndpointTypeDetection,
  writeEndpointTypeDetection,
} from '../endpointTypeCacheCore';
import { SERVING_ENGINE_ROOT_PATHS } from '../servingEngineDetectionRules';

/** 构造一个 200 响应观测 */
function ok(body: string, headers: Record<string, string> = {}): EndpointObservation {
  return { status: 200, headers, body };
}

/** 构造 `/models` 卡片响应 */
function modelsBody(entries: Array<Record<string, unknown>>): string {
  return JSON.stringify({ data: entries });
}

describe('端点 base URL 与探测计划', () => {
  it('endpointRootUrl 去掉尾斜杠与 /v1 段', () => {
    expect(endpointRootUrl('http://127.0.0.1:8000/v1/')).toBe('http://127.0.0.1:8000');
    expect(endpointRootUrl('http://127.0.0.1:8000/v1?x=1#h')).toBe(
      'http://127.0.0.1:8000',
    );
    expect(endpointRootUrl('not a url')).toBeUndefined();
  });

  it('endpointProbePlan 生成 models 与全部 root 路由', () => {
    const plan = endpointProbePlan('http://127.0.0.1:8000/v1');
    expect(plan?.models).toBe('http://127.0.0.1:8000/v1/models');
    expect(plan?.root.map((probe) => probe.path)).toEqual([...SERVING_ENGINE_ROOT_PATHS]);
    expect(plan?.root.some((probe) => probe.path === '/live')).toBe(true);
    expect(endpointProbePlan('not a url')).toBeUndefined();
  });
});

describe('端点指纹识别', () => {
  it('sglang：卡片 owned_by 命中', () => {
    const match = detectEndpointType({
      models: ok(modelsBody([{ id: 'm', object: 'model', owned_by: 'sglang' }])),
      root: {},
    });
    expect(match?.type).toBe('sglang');
  });

  it('localai：无 owner 卡片 + /version 佐证', () => {
    const observations: EndpointObservations = {
      models: ok(modelsBody([{ id: 'm', object: 'model' }])),
      root: { '/version': ok(JSON.stringify({ version: '2.0' })) },
    };
    expect(detectEndpointType(observations)?.type).toBe('localai');
  });

  it('dynamo：/live 存活正文命中', () => {
    const observations: EndpointObservations = {
      root: { '/live': ok(JSON.stringify({ message: 'Service is live' })) },
    };
    expect(detectEndpointType(observations)?.type).toBe('dynamo');
  });

  it('koboldcpp：Server 响应头命中', () => {
    const observations: EndpointObservations = {
      models: ok(modelsBody([{ id: 'm', object: 'model', owned_by: 'someone' }]), {
        server: 'KoboldCppServer/1.0',
      }),
      root: {},
    };
    expect(detectEndpointType(observations)?.type).toBe('koboldcpp');
  });

  it('mistral.rs：owned_by=local + system-info 路由佐证', () => {
    const observations: EndpointObservations = {
      models: ok(modelsBody([{ id: 'm', object: 'model', owned_by: 'local' }])),
      root: { '/v1/system/info': ok('{}') },
    };
    expect(detectEndpointType(observations)?.type).toBe('mistral.rs');
  });

  it('最强匹配层胜出：Server 头（强）压过 owned_by 卡片（弱）', () => {
    const observations: EndpointObservations = {
      models: ok(modelsBody([{ id: 'm', object: 'model', owned_by: 'sglang' }]), {
        server: 'KoboldCppServer/1.0',
      }),
      root: {},
    };
    expect(detectEndpointType(observations)?.type).toBe('koboldcpp');
  });

  it('同层多类型歧义时返回 undefined', () => {
    const observations: EndpointObservations = {
      root: {
        '/live': ok(JSON.stringify({ message: 'Service is live' })),
        '/v1/cluster/auth': ok(JSON.stringify({ auth: true })),
      },
    };
    expect(detectEndpointType(observations)).toBeUndefined();
  });
});

describe('探测结论与缓存', () => {
  it('命中直接结论', () => {
    const plan = endpointProbePlan('http://127.0.0.1:8000/v1');
    const observations: EndpointObservations = {
      models: ok(modelsBody([{ id: 'm', object: 'model', owned_by: 'sglang' }])),
      root: {},
    };
    const detection = concludeEndpointProbe(plan!, observations, 1000);
    expect(detection).toEqual({ checkedAt: 1000, type: 'sglang', evidence: expect.any(String) });
  });

  it('未命中且所有 GET 有响应才结论，缺响应返回 undefined', () => {
    const plan = endpointProbePlan('http://127.0.0.1:8000/v1')!;
    const unknownModels = ok(modelsBody([{ id: 'm', object: 'model', owned_by: 'mystery' }]));
    const rootAll: Record<string, EndpointObservation | undefined> = {};
    for (const path of SERVING_ENGINE_ROOT_PATHS) {
      rootAll[path] = { status: 500, headers: {}, body: '' };
    }
    expect(
      concludeEndpointProbe(plan, { models: unknownModels, root: rootAll }, 1),
    ).toEqual({ checkedAt: 1 });
    expect(
      concludeEndpointProbe(plan, { models: unknownModels, root: {} }, 1),
    ).toBeUndefined();
  });

  it('probeEndpointType 从 /models 命中时不再请求 root 路由', async () => {
    const calls: string[] = [];
    const fetchImpl: EndpointFetch = async (url) => {
      calls.push(url);
      return {
        status: 200,
        headers: { forEach: () => undefined },
        text: async () => modelsBody([{ id: 'm', object: 'model', owned_by: 'sglang' }]),
      };
    };
    const detection = await probeEndpointType({
      fetch: fetchImpl,
      baseUrl: 'http://127.0.0.1:8000/v1',
      headers: {},
    });
    expect(detection?.type).toBe('sglang');
    expect(calls).toEqual(['http://127.0.0.1:8000/v1/models']);
  });

  it('probeEndpointType 传输失败返回 undefined', async () => {
    const fetchImpl: EndpointFetch = async () => {
      throw new Error('connection refused');
    };
    expect(
      await probeEndpointType({
        fetch: fetchImpl,
        baseUrl: 'http://127.0.0.1:8000/v1',
        headers: {},
      }),
    ).toBeUndefined();
  });

  it('缓存：命中 7 天、未命中 1 天，键剥离凭据', () => {
    clearEndpointTypeDetectionCache();
    const checkedAt = 1_000;
    writeEndpointTypeDetection('custom', 'http://u:p@127.0.0.1:8000/v1?k=1', {
      checkedAt,
      type: 'sglang',
    });
    // 凭据/查询被剥离：不同写法命中同一缓存
    expect(readEndpointTypeDetection('custom', 'http://127.0.0.1:8000/v1', checkedAt + 1)?.type).toBe(
      'sglang',
    );
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    expect(
      readEndpointTypeDetection('custom', 'http://127.0.0.1:8000/v1', checkedAt + sevenDays + 1),
    ).toBeUndefined();

    writeEndpointTypeDetection('custom', 'http://127.0.0.1:9000/v1', { checkedAt });
    const twoDays = 2 * 24 * 60 * 60 * 1000;
    expect(
      readEndpointTypeDetection('custom', 'http://127.0.0.1:9000/v1', checkedAt + twoDays),
    ).toBeUndefined();
    clearEndpointTypeDetectionCache();
  });
});
