import {
  resolveRuntimeEndpointType,
  type RuntimeEndpointTypeInput,
} from '../endpointTypeResolveCore';
import {
  clearEndpointTypeDetectionCache,
  writeEndpointTypeDetection,
} from '../../compat/endpointTypeCacheCore';
import type { EndpointFetch } from '../../compat/endpointDetectionTypes';

/** 构造一个可记录 URL 的探测 fetch 假实现 */
function makeFetch(
  body: string,
  headers: Record<string, string> = {},
): { fetchImpl: EndpointFetch; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl: EndpointFetch = async (url) => {
    calls.push(url);
    return {
      status: 200,
      headers: {
        forEach: (callback: (value: string, name: string) => void) => {
          for (const [name, value] of Object.entries(headers)) {
            callback(value, name);
          }
        },
      },
      text: async () => body,
    };
  };
  return { fetchImpl, calls };
}

/** 构造自定义 OpenAI chat 端点的解析入参 */
function baseInput(
  overrides: Partial<RuntimeEndpointTypeInput> = {},
): RuntimeEndpointTypeInput {
  return {
    providerKey: 'custom-x',
    vendorId: 'custom',
    baseUrl: 'http://127.0.0.1:8000/v1',
    apiProtocol: 'openai-completions',
    isKnownProvider: () => false,
    ...overrides,
  };
}

/** `/models` 卡片 body：按 owned_by 指纹构造 */
function modelsBody(ownedBy: string): string {
  return JSON.stringify({ data: [{ id: 'm', object: 'model', owned_by: ownedBy }] });
}

beforeEach(() => {
  clearEndpointTypeDetectionCache();
});

describe('resolveRuntimeEndpointType', () => {
  it('显式声明优先且不触发探测', async () => {
    const { fetchImpl, calls } = makeFetch('{}');
    await expect(
      resolveRuntimeEndpointType(baseInput({ explicitType: 'trtllm', fetchImpl })),
    ).resolves.toBe('tensorrt-llm');
    expect(calls).toEqual([]);
  });

  it('命中缓存时不再探测', async () => {
    writeEndpointTypeDetection('custom-x', 'http://127.0.0.1:8000/v1', {
      checkedAt: 1000,
      type: 'sglang',
    });
    const { fetchImpl, calls } = makeFetch('{}');
    await expect(
      resolveRuntimeEndpointType(baseInput({ fetchImpl, now: () => 2000 })),
    ).resolves.toBe('sglang');
    expect(calls).toEqual([]);
  });

  it('未缓存的自定义端点通过 /models 指纹探测', async () => {
    const { fetchImpl, calls } = makeFetch(modelsBody('sglang'));
    await expect(resolveRuntimeEndpointType(baseInput({ fetchImpl }))).resolves.toBe('sglang');
    expect(calls).toEqual(['http://127.0.0.1:8000/v1/models']);
  });

  it('探测命中后写入缓存，二次解析复用不再探测', async () => {
    const first = makeFetch(modelsBody('sglang'));
    await expect(resolveRuntimeEndpointType(baseInput({ fetchImpl: first.fetchImpl }))).resolves.toBe(
      'sglang',
    );
    const second = makeFetch(modelsBody('sglang'));
    await expect(
      resolveRuntimeEndpointType(baseInput({ fetchImpl: second.fetchImpl })),
    ).resolves.toBe('sglang');
    expect(second.calls).toEqual([]);
  });

  it('名称携带类型时不探测', async () => {
    const { fetchImpl, calls } = makeFetch('{}');
    await expect(
      resolveRuntimeEndpointType(baseInput({ providerKey: 'acme-sglang', fetchImpl })),
    ).resolves.toBe('sglang');
    expect(calls).toEqual([]);
  });

  it('已知 provider 不探测且不按名推断', async () => {
    const { fetchImpl, calls } = makeFetch('{}');
    await expect(
      resolveRuntimeEndpointType(
        baseInput({
          providerKey: 'openai',
          vendorId: 'openai',
          isKnownProvider: () => true,
          fetchImpl,
        }),
      ),
    ).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('非 OpenAI chat 协议不探测', async () => {
    const { fetchImpl, calls } = makeFetch('{}');
    await expect(
      resolveRuntimeEndpointType(baseInput({ apiProtocol: 'anthropic-messages', fetchImpl })),
    ).resolves.toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('探测传输失败返回 undefined 且不缓存（下次重试）', async () => {
    let attempts = 0;
    const fetchImpl: EndpointFetch = async () => {
      attempts += 1;
      throw new Error('connection refused');
    };
    await expect(resolveRuntimeEndpointType(baseInput({ fetchImpl }))).resolves.toBeUndefined();
    await expect(resolveRuntimeEndpointType(baseInput({ fetchImpl }))).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });
});
