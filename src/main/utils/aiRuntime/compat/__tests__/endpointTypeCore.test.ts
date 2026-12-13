import {
  closestEndpointType,
  closestValue,
  endpointTypeAliases,
  endpointTypeOfName,
  endpointTypes,
  endpointTypeProbeBaseUrl,
  impliedEndpointType,
  resolveProviderApi,
  resolveProviderEndpointType,
} from '../endpointTypeCore';

describe('closestValue 保守模糊匹配', () => {
  it('大小写与标点归一后精确命中', () => {
    expect(closestValue('vLLM', ['vllm', 'sglang'])).toBe('vllm');
    expect(closestValue('llama_cpp', ['llama.cpp', 'vllm'])).toBe('llama.cpp');
  });

  it('别名映射到词表值', () => {
    expect(closestValue('aphrodite', ['vllm'], { aphrodite: 'vllm' })).toBe('vllm');
  });

  it('唯一缩写命中，歧义缩写不命中', () => {
    expect(closestValue('kobold', ['koboldcpp', 'localai'])).toBe('koboldcpp');
    expect(closestValue('l', ['localai', 'lmdeploy'])).toBeUndefined();
  });

  it('唯一值在 <=2 编辑距离内命中，并列则不命中', () => {
    expect(closestValue('xinfernce', ['xinference', 'localai'])).toBe('xinference');
    expect(closestValue('abcd', ['abce', 'abcf'])).toBeUndefined();
  });

  it('无接近值返回 undefined', () => {
    expect(closestValue('zzzzzz', ['vllm', 'sglang'])).toBeUndefined();
    expect(closestValue('', ['vllm'])).toBeUndefined();
  });
});

describe('端点类型词表与名称携带', () => {
  it('endpointTypes 覆盖 9 个本地引擎', () => {
    const types = endpointTypes();
    for (const id of [
      'sglang',
      'tensorrt-llm',
      'dynamo',
      'lmdeploy',
      'mlx-lm',
      'mistral.rs',
      'tabbyapi',
      'koboldcpp',
      'localai',
      'xinference',
    ]) {
      expect(types).toContain(id);
    }
  });

  it('endpointTypeAliases 暴露引擎别名', () => {
    expect(endpointTypeAliases().trtllm).toBe('tensorrt-llm');
    expect(endpointTypeAliases().exllamav2).toBe('tabbyapi');
  });

  it('名称前后缀携带类型', () => {
    expect(endpointTypeOfName('acme-sglang')).toBe('sglang');
    expect(endpointTypeOfName('sglang')).toBe('sglang');
    expect(endpointTypeOfName('aphrodite-prod')).toBe('vllm');
    expect(endpointTypeOfName('tensorrt-llm')).toBe('tensorrt-llm');
  });

  it('同时携带两个类型或未知名称返回 undefined', () => {
    expect(endpointTypeOfName('sglang-and-tabbyapi')).toBeUndefined();
    expect(endpointTypeOfName('plain-gateway')).toBeUndefined();
  });

  it('closestEndpointType 结合名称与模糊匹配', () => {
    expect(closestEndpointType('tensorrt_llm')).toBe('tensorrt-llm');
    expect(closestEndpointType('trtllm')).toBe('tensorrt-llm');
    expect(closestEndpointType('kobold-cpp')).toBe('koboldcpp');
  });
});

describe('provider 端点类型解析', () => {
  it('显式 type 直接返回', () => {
    expect(resolveProviderEndpointType('custom-x', { type: 'koboldcpp' })).toBe('koboldcpp');
  });

  it('发现协议暗示端点类型', () => {
    expect(impliedEndpointType('sglang')).toBe('sglang');
    expect(impliedEndpointType('openai')).toBeUndefined();
    expect(
      resolveProviderEndpointType('custom-x', { discovery: { type: 'lmdeploy' } }),
    ).toBe('lmdeploy');
  });

  it('名称携带优先，其次回退已探测缓存', () => {
    expect(resolveProviderEndpointType('acme-sglang', {})).toBe('sglang');
    expect(resolveProviderEndpointType('plain-x', {}, 'tabbyapi')).toBe('tabbyapi');
  });

  it('已知目录 provider 名称不暗示类型', () => {
    const known = (id: string): boolean => id === 'vllm';
    expect(resolveProviderEndpointType('vllm', {}, undefined, known)).toBeUndefined();
  });

  it('resolveProviderApi 显式端点 type 默认 chat completions', () => {
    expect(resolveProviderApi({ api: 'anthropic-messages' })).toBe('anthropic-messages');
    expect(resolveProviderApi({ type: 'sglang' })).toBe('openai-completions');
    expect(resolveProviderApi({})).toBeUndefined();
  });
});

describe('端点探测 baseUrl 判定', () => {
  it('自定义、http(s)、未隐含类型时可探测', () => {
    expect(
      endpointTypeProbeBaseUrl('plain-x', {
        api: 'openai-completions',
        baseUrl: 'http://127.0.0.1:8000/v1',
      }),
    ).toBe('http://127.0.0.1:8000/v1');
  });

  it('已隐含类型、已知 provider、非 http、非 chat completions 均不探测', () => {
    expect(
      endpointTypeProbeBaseUrl('acme-sglang', {
        api: 'openai-completions',
        baseUrl: 'http://127.0.0.1:8000/v1',
      }),
    ).toBeUndefined();
    expect(
      endpointTypeProbeBaseUrl('vllm', {
        api: 'openai-completions',
        baseUrl: 'http://127.0.0.1:8000/v1',
      }, (id) => id === 'vllm'),
    ).toBeUndefined();
    expect(
      endpointTypeProbeBaseUrl('plain-x', { api: 'openai-completions', baseUrl: 'ftp://x' }),
    ).toBeUndefined();
    expect(
      endpointTypeProbeBaseUrl('plain-x', {
        api: 'anthropic-messages',
        baseUrl: 'http://127.0.0.1:8000/v1',
      }),
    ).toBeUndefined();
  });
});
