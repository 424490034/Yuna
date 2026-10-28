// info 翻译 SSE 工具回归测试
// info 校验翻译仍调用宿主 AppAITranslate 路由，并正确处理流式增量、完成与 HTTP 错误

import { NodeIPCServerUrl } from '../../../../../../consts/request';

// info 隔离渲染层端口获取，避免加载完整 axios 初始化链
jest.mock('../../../../../../../setupAxios', () => ({
  getServePort: () => 13114,
}));

import { translateText } from '../translate';

// info 流式响应构造参数
interface StreamChunkConfig {
  ok?: boolean;
  status?: number;
  bodyText?: string;
}

// info 构造带 SSE 流的 Response
const createStreamResponse = ({
  ok = true,
  status = 200,
  bodyText = '',
}: StreamChunkConfig = {}): Response => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (bodyText) {
        controller.enqueue(encoder.encode(bodyText));
      }
      controller.close();
    },
  });

  return {
    ok,
    status,
    body: stream,
    text: async () => (ok ? '' : bodyText),
  } as unknown as Response;
};

// info fetch 桩
const mockFetch = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch as unknown as typeof fetch;
});

describe('translateText 宿主源回归', () => {
  it('调用宿主 AppAITranslate 路由并透传翻译参数', async () => {
    mockFetch.mockResolvedValueOnce(
      createStreamResponse({
        bodyText:
          'data: {"type":"text-delta","text":"Hello"}\n\n' +
          'data: {"type":"done"}\n\n',
      }),
    );

    const onResponse = jest.fn();
    const result = await translateText(
      {
        text: '你好',
        targetLanguage: 'en-us',
        sourceLanguage: 'zh-cn',
        modelId: 'openai/gpt-4o',
      },
      { onResponse },
    );

    expect(result).toBe('Hello');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(
      `http://localhost:13114/api${NodeIPCServerUrl.AppAITranslate}`,
    );
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      text: '你好',
      targetLanguage: 'en-us',
      sourceLanguage: 'zh-cn',
      modelId: 'openai/gpt-4o',
    });
    expect(onResponse).toHaveBeenCalledWith('Hello', false);
    expect(onResponse).toHaveBeenCalledWith('Hello', true);
  });

  it('HTTP 非 2xx 时抛出带响应正文的错误', async () => {
    mockFetch.mockResolvedValueOnce(
      createStreamResponse({
        ok: false,
        status: 500,
        bodyText: 'upstream failed',
      }),
    );

    await expect(
      translateText({ text: '你好', targetLanguage: 'en-us' }),
    ).rejects.toThrow('翻译请求失败: upstream failed');
  });

  it('HTTP 非 2xx 且无正文时携带状态码', async () => {
    mockFetch.mockResolvedValueOnce(
      createStreamResponse({ ok: false, status: 502 }),
    );

    await expect(
      translateText({ text: '你好', targetLanguage: 'en-us' }),
    ).rejects.toThrow('翻译请求失败（HTTP 502）');
  });
});
