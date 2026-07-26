/**
 * @jest-environment node
 */
// info siliconImageModel 单元测试
// info 覆盖 body 构造、响应解析、错误处理、aspectRatio 警告等

import {
  APICallError,
  type ImageModelV3CallOptions,
} from '@ai-sdk/provider';

import {
  createSiliconImageModel,
  type SiliconImageModelConfig,
  SiliconImageModel,
} from '../siliconImageModel';

// info 构造 mock Response
function makeResponse(
  body: unknown,
  init: { ok?: boolean; status?: number; statusText?: string } = {},
): Response {
  const status = init.status ?? 200;
  const statusText = init.statusText ?? '';
  const headers = new Headers({ 'content-type': 'application/json' });

  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers,
  }) as unknown as Response & { ok: boolean };
}

// info 构造默认配置
function makeConfig(
  overrides: Partial<SiliconImageModelConfig> = {},
): SiliconImageModelConfig {
  return {
    provider: 'silicon',
    url: ({ path }: { modelId: string; path: string }) =>
      `https://api.siliconflow.cn/v1${path}`,
    headers: (): Record<string, string | undefined> => ({
      Authorization: 'Bearer test-key',
    }),
    fetch: jest.fn() as unknown as typeof globalThis.fetch,
    ...overrides,
  };
}

// info 构造默认 options
function makeOptions(
  overrides: Partial<ImageModelV3CallOptions> = {},
): ImageModelV3CallOptions {
  return {
    prompt: 'a cat',
    n: 1,
    size: undefined,
    aspectRatio: undefined,
    seed: undefined,
    files: undefined,
    mask: undefined,
    providerOptions: {},
    abortSignal: undefined,
    headers: undefined,
    ...overrides,
  } as ImageModelV3CallOptions;
}

// info 测试套件
describe('SiliconImageModel', () => {
  // info 标识符
  it('specificationVersion 为 v3，maxImagesPerCall 为 4', () => {
    const model = createSiliconImageModel('Kolors', makeConfig());

    expect(model.specificationVersion).toBe('v3');
    expect(model.maxImagesPerCall).toBe(4);
  });

  // info 基本请求与响应解析
  it('基本请求与响应解析', async () => {
    const fetch = jest.fn().mockResolvedValue(
      makeResponse({
        images: [{ url: 'https://img/1.png' }, { url: 'https://img/2.png' }],
      }),
    );
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    const result = await model.doGenerate(makeOptions());

    expect(result.images).toEqual([
      'https://img/1.png',
      'https://img/2.png',
    ]);
    // info 验证请求 body
    const call = fetch.mock.calls[0];
    const body = JSON.parse((call[1] as RequestInit).body as string);
    expect(body.model).toBe('Kolors');
    expect(body.prompt).toBe('a cat');
  });

  // info data 字段与 b64_json 解析
  it('data 字段与 b64_json 解析', async () => {
    const fetch = jest.fn().mockResolvedValue(
      makeResponse({
        data: [{ b64_json: 'abc' }],
      }),
    );
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    const result = await model.doGenerate(makeOptions());

    expect(result.images).toEqual(['abc']);
  });

  // info size 设置时写入 image_size
  it('size 设置时写入 image_size', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await model.doGenerate(makeOptions({ size: '1024x1024' }));

    const body = JSON.parse(
      (fetch.mock.calls[0][1] as RequestInit).body as string,
    );
    expect(body.image_size).toBe('1024x1024');
  });

  // info n>1 时写入 batch_size
  it('n>1 时写入 batch_size', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await model.doGenerate(makeOptions({ n: 4 }));

    const body = JSON.parse(
      (fetch.mock.calls[0][1] as RequestInit).body as string,
    );
    expect(body.batch_size).toBe(4);
  });

  // info seed 优先级：options.seed > bag.seed(number) > bag.seed(string)
  it('seed 优先级：options.seed > bag.seed(number) > bag.seed(string)', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await model.doGenerate(
      makeOptions({
        seed: 42,
        providerOptions: { silicon: { seed: 100 } } as never,
      }),
    );

    const body = JSON.parse(
      (fetch.mock.calls[0][1] as RequestInit).body as string,
    );
    expect(body.seed).toBe(42);
  });

  // info bag.seed 数字字符串解析
  it('bag.seed 数字字符串解析为 number', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await model.doGenerate(
      makeOptions({
        providerOptions: { silicon: { seed: '200' } } as never,
      }),
    );

    const body = JSON.parse(
      (fetch.mock.calls[0][1] as RequestInit).body as string,
    );
    expect(body.seed).toBe(200);
  });

  // info 可选参数透传
  it('可选参数透传（negative_prompt 等）', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await model.doGenerate(
      makeOptions({
        providerOptions: {
          silicon: {
            negative_prompt: 'bad quality',
            num_inference_steps: 30,
            guidance_scale: 7.5,
          },
        } as never,
      }),
    );

    const body = JSON.parse(
      (fetch.mock.calls[0][1] as RequestInit).body as string,
    );
    expect(body.negative_prompt).toBe('bad quality');
    expect(body.num_inference_steps).toBe(30);
    expect(body.guidance_scale).toBe(7.5);
  });

  // info 空字符串/ null 值不透传
  it('空字符串/null 值不透传', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await model.doGenerate(
      makeOptions({
        providerOptions: {
          silicon: {
            negative_prompt: '',
            num_inference_steps: null,
          },
        } as never,
      }),
    );

    const body = JSON.parse(
      (fetch.mock.calls[0][1] as RequestInit).body as string,
    );
    expect(body.negative_prompt).toBeUndefined();
    expect(body.num_inference_steps).toBeUndefined();
  });

  // info aspectRatio 不支持警告
  it('aspectRatio 不支持时记录警告', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    const result = await model.doGenerate(makeOptions({ aspectRatio: '1:1' }));

    expect(result.warnings).toContainEqual({
      type: 'unsupported',
      feature: 'aspectRatio',
      details: 'SiliconFlow uses `image_size` (WxH); aspectRatio is ignored.',
    });
  });

  // info mask 不支持警告
  it('mask 不支持时记录警告', async () => {
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    const result = await model.doGenerate(
      makeOptions({
        mask: { type: 'file', data: 'data:image/png;base64,abc', mediaType: 'image/png' },
      }),
    );

    expect(result.warnings).toContainEqual({
      type: 'unsupported',
      feature: 'mask',
    });
  });

  // info HTTP 非 2xx 抛 APICallError
  it('HTTP 非 2xx 抛 APICallError', async () => {
    const fetch = jest.fn().mockResolvedValue(
      makeResponse(
        { error: 'invalid' },
        { ok: false, status: 400, statusText: 'Bad Request' },
      ),
    );
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await expect(model.doGenerate(makeOptions())).rejects.toBeInstanceOf(
      APICallError,
    );
  });

  // info 非法 JSON 抛 APICallError
  it('非法 JSON 抛 APICallError', async () => {
    const fetch = jest.fn().mockResolvedValue(
      new Response('not-json', { status: 200 }) as unknown as Response,
    );
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ fetch: fetch as unknown as typeof globalThis.fetch }),
    );

    await expect(model.doGenerate(makeOptions())).rejects.toBeInstanceOf(
      APICallError,
    );
  });

  // info provider 读取器
  it('provider 读取器返回 config.provider', () => {
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({ provider: 'silicon-test' }),
    );

    expect(model.provider).toBe('silicon-test');
  });

  // info 使用 _internal.currentDate 作为时间戳
  it('使用 _internal.currentDate 作为时间戳', async () => {
    const fixedDate = new Date('2025-01-01T00:00:00Z');
    const fetch = jest.fn().mockResolvedValue(makeResponse({ images: [] }));
    const model = createSiliconImageModel(
      'Kolors',
      makeConfig({
        fetch: fetch as unknown as typeof globalThis.fetch,
        _internal: { currentDate: () => fixedDate },
      }),
    );

    const result = await model.doGenerate(makeOptions());

    expect(result.response.timestamp).toBe(fixedDate);
  });

  // info SiliconImageModel 可直接 new
  it('SiliconImageModel 可直接 new', () => {
    const model = new SiliconImageModel('Kolors', makeConfig());

    expect(model.modelId).toBe('Kolors');
  });
});
