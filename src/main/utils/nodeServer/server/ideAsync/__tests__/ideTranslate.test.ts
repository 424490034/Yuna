/**
 * ideTranslate 批量翻译接口测试：成功映射 / 围栏解析 / 失败回落 / 截断上限。
 */

jest.mock('ai', () => ({ generateText: jest.fn() }));

jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  resolveIdeAuxiliaryModelConfig: jest.fn(() => null),
  resolveIdeModelRuntimeConfig: jest.fn(),
}));

jest.mock('../../../../aiRuntime/core/modelFactory', () => ({
  createLanguageModel: jest.fn(() => ({})),
}));

import { generateText } from 'ai';
import {
  resolveIdeAuxiliaryModelConfig,
  resolveIdeModelRuntimeConfig,
} from '../../../../aiRuntime/ide/chat/ideChatService';
import { ideTranslateHandler, type IdeTranslateReq } from '../ideTranslate';

/** generateText 模型调用替身 */
const generateTextMock = jest.mocked(generateText);

/** 辅助角色解析替身 */
const auxiliaryConfigMock = jest.mocked(resolveIdeAuxiliaryModelConfig);

/** 默认模型解析替身 */
const defaultConfigMock = jest.mocked(resolveIdeModelRuntimeConfig);

/** 构造路由处理入参 */
function buildProps(body: IdeTranslateReq): Parameters<typeof ideTranslateHandler>[0] {
  return { requestBody: { body } } as never;
}

/** 让模型解析走默认链并返回可用配置 */
function mockDefaultModelAvailable(): void {
  auxiliaryConfigMock.mockReturnValue(null);
  defaultConfigMock.mockReturnValue({ ok: true, config: {} } as never);
}

/** 让 generateText 返回指定文本 */
function mockModelText(text: string): void {
  generateTextMock.mockResolvedValue({ text } as never);
}

/** 读取首次模型调用的 prompt 载荷 */
function readPromptPayload(): {
  targetLocale: string;
  items: Array<{ key: string; text: string }>;
} {
  const call = generateTextMock.mock.calls[0][0] as { prompt: string };
  return JSON.parse(call.prompt) as {
    targetLocale: string;
    items: Array<{ key: string; text: string }>;
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  auxiliaryConfigMock.mockReturnValue(null);
  defaultConfigMock.mockReturnValue({ ok: true, config: {} } as never);
});

describe('ideTranslate · 成功路径', () => {
  it('模型成功时返回 key→译文映射，并优先使用翻译角色配置', async () => {
    auxiliaryConfigMock.mockReturnValue({} as never);
    mockModelText('{"k1":"译文一","k2":"译文二"}');

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [
          { key: 'k1', text: 'Source one' },
          { key: 'k2', text: 'Source two' },
        ],
        targetLocale: 'zh-CN',
      }),
    );

    expect(resp.data.ok).toBe(true);
    expect(resp.data.translations).toEqual({ k1: '译文一', k2: '译文二' });
    expect(defaultConfigMock).not.toHaveBeenCalled();
    expect(readPromptPayload()).toEqual({
      targetLocale: 'zh-CN',
      items: [
        { key: 'k1', text: 'Source one' },
        { key: 'k2', text: 'Source two' },
      ],
    });
  });

  it('解析带 Markdown 围栏的 JSON 输出', async () => {
    mockModelText('```json\n{"k1":"译文一"}\n```');

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [{ key: 'k1', text: 'Source one' }],
        targetLocale: 'en',
      }),
    );

    expect(resp.data).toEqual({ ok: true, translations: { k1: '译文一' } });
  });

  it('译文值内含 Markdown 代码块时仍按合法 JSON 解析', async () => {
    const fencedValue = 'use ```bash\nnpm i\n``` ok';
    mockModelText(JSON.stringify({ k1: fencedValue }));

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [{ key: 'k1', text: 'Source one' }],
        targetLocale: 'zh-CN',
      }),
    );

    expect(resp.data).toEqual({ ok: true, translations: { k1: fencedValue } });
  });

  it('非 JSON 垃圾输出回落原文', async () => {
    mockModelText('抱歉，我无法完成该翻译。');

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [{ key: 'k1', text: 'Source one' }],
        targetLocale: 'zh-CN',
      }),
    );

    expect(resp.data).toEqual({ ok: true, translations: { k1: 'Source one' } });
  });

  it('缺失 key 时回落原文，译文为空字符串也回落原文', async () => {
    mockModelText('{"k1":"译文一","k2":"   "}');

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [
          { key: 'k1', text: 'Source one' },
          { key: 'k2', text: 'Source two' },
          { key: 'k3', text: 'Source three' },
        ],
        targetLocale: 'zh-CN',
      }),
    );

    expect(resp.data).toEqual({
      ok: true,
      translations: {
        k1: '译文一',
        k2: 'Source two',
        k3: 'Source three',
      },
    });
  });

  it('空 texts 直接返回空映射且不调用模型', async () => {
    const resp = await ideTranslateHandler(
      buildProps({ texts: [], targetLocale: 'zh-CN' }),
    );

    expect(resp.data).toEqual({ ok: true, translations: {} });
    expect(generateTextMock).not.toHaveBeenCalled();
  });
});

describe('ideTranslate · 失败回落', () => {
  it('辅助角色与默认链均不可用时回落原文', async () => {
    auxiliaryConfigMock.mockReturnValue(null);
    defaultConfigMock.mockReturnValue({ ok: false } as never);

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [{ key: 'k1', text: 'Source one' }],
        targetLocale: 'zh-CN',
      }),
    );

    expect(resp.data).toEqual({ ok: false, translations: { k1: 'Source one' } });
    expect(generateTextMock).not.toHaveBeenCalled();
  });

  it('模型调用抛错时回落原文', async () => {
    mockDefaultModelAvailable();
    generateTextMock.mockRejectedValue(new Error('model down'));

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [
          { key: 'k1', text: 'Source one' },
          { key: 'k2', text: 'Source two' },
        ],
        targetLocale: 'zh-CN',
      }),
    );

    expect(resp.data).toEqual({
      ok: false,
      translations: { k1: 'Source one', k2: 'Source two' },
    });
  });
});

describe('ideTranslate · 批量上限与截断', () => {
  it('超过 60 条时仅翻译前 60 条', async () => {
    mockDefaultModelAvailable();
    mockModelText('{}');
    const texts = Array.from({ length: 61 }, (_, index) => ({
      key: `k${index}`,
      text: `Source ${index}`,
    }));

    const resp = await ideTranslateHandler(
      buildProps({ texts, targetLocale: 'zh-CN' }),
    );

    const payload = readPromptPayload();
    expect(payload.items).toHaveLength(60);
    expect(payload.items[59]).toEqual({ key: 'k59', text: 'Source 59' });
    expect(Object.keys(resp.data.translations)).toHaveLength(60);
    expect(resp.data.translations.k60).toBeUndefined();
  });

  it('单条文本超过 4000 字符时截断，失败回落仍用完整原文', async () => {
    mockDefaultModelAvailable();
    mockModelText('{}');
    const longText = 'x'.repeat(4500);

    const resp = await ideTranslateHandler(
      buildProps({
        texts: [{ key: 'k1', text: longText }],
        targetLocale: 'en',
      }),
    );

    const payload = readPromptPayload();
    expect(payload.items[0].text).toHaveLength(4000);
    expect(resp.data).toEqual({ ok: true, translations: { k1: longText } });
  });
});
