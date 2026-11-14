import {
  applyGoogleRequestBodyShaping,
  hasGoogleRequestBodyShaping,
  resolveGoogleRequestShapingAxes,
  shouldReplayGoogleNativeContent,
} from '../googleRequestShapingCore';
import { createGoogleRequestBodyShapingFetch } from '../../core/googleRequestBodyShapingFetch';

describe('googleRequestShapingCore', () => {
  it('缺省三轴全部关闭（零行为变化）', () => {
    const axes = resolveGoogleRequestShapingAxes(undefined);
    expect(axes).toEqual({
      omitSampling: false,
      pinMaxOutputTokens: false,
      nativeReplay: false,
    });
    expect(hasGoogleRequestBodyShaping(axes)).toBe(false);
    expect(shouldReplayGoogleNativeContent(undefined)).toBe(false);
  });

  it('仅显式 true 开启', () => {
    const axes = resolveGoogleRequestShapingAxes({
      googleOmitSampling: true,
      googlePinMaxOutputTokens: true,
      googleNativeReplay: true,
    });
    expect(axes).toEqual({
      omitSampling: true,
      pinMaxOutputTokens: true,
      nativeReplay: true,
    });
    expect(hasGoogleRequestBodyShaping(axes)).toBe(true);
    expect(shouldReplayGoogleNativeContent({ googleNativeReplay: true })).toBe(true);
  });

  it('omit 轴移除采样参数并保留其他配置', () => {
    const body = {
      contents: [],
      generationConfig: {
        temperature: 0.7,
        topP: 0.95,
        topK: 64,
        maxOutputTokens: 1024,
        thinkingConfig: { thinkingBudget: 512 },
      },
    };
    const next = applyGoogleRequestBodyShaping({
      body,
      axes: {
        omitSampling: true,
        pinMaxOutputTokens: false,
        nativeReplay: false,
      },
    });
    expect(next).not.toBe(body);
    expect(next.generationConfig).toEqual({
      maxOutputTokens: 1024,
      thinkingConfig: { thinkingBudget: 512 },
    });
    // 原对象不被修改
    expect((body.generationConfig as Record<string, unknown>).temperature).toBe(0.7);
  });

  it('pin 轴固定输出上限为模型最大值', () => {
    const body = { generationConfig: { temperature: 1 } };
    const next = applyGoogleRequestBodyShaping({
      body,
      axes: {
        omitSampling: false,
        pinMaxOutputTokens: true,
        nativeReplay: false,
      },
      modelMaxOutputTokens: 65536,
    });
    expect(next.generationConfig).toEqual({
      temperature: 1,
      maxOutputTokens: 65536,
    });
  });

  it('无模型上限时 pin 轴不产生改写', () => {
    const body = { generationConfig: { temperature: 1 } };
    const next = applyGoogleRequestBodyShaping({
      body,
      axes: {
        omitSampling: false,
        pinMaxOutputTokens: true,
        nativeReplay: false,
      },
    });
    expect(next).toBe(body);
  });

  it('无需改写时返回原引用', () => {
    const body = { contents: [] };
    const next = applyGoogleRequestBodyShaping({
      body,
      axes: {
        omitSampling: false,
        pinMaxOutputTokens: false,
        nativeReplay: true,
      },
    });
    expect(next).toBe(body);
  });

  it('fetch 包装按轴改写出站 JSON 并经底层 fetch 发送', async () => {
    const seen: string[] = [];
    const baseFetch = (async (
      _input: string | URL | globalThis.Request,
      init?: RequestInit,
    ): Promise<Response> => {
      seen.push(String(init?.body ?? ''));
      return {} as unknown as Response;
    }) as typeof fetch;
    const shapedFetch = createGoogleRequestBodyShapingFetch({
      baseFetch,
      axes: {
        omitSampling: true,
        pinMaxOutputTokens: true,
        nativeReplay: false,
      },
      modelMaxOutputTokens: 8192,
    });
    await shapedFetch('https://example.test/v1beta/models/x:streamGenerateContent', {
      method: 'POST',
      body: JSON.stringify({
        contents: [],
        generationConfig: { temperature: 0.2, topP: 0.9 },
      }),
    });
    expect(seen).toHaveLength(1);
    const parsed = JSON.parse(seen[0]) as {
      generationConfig: Record<string, unknown>;
    };
    expect(parsed.generationConfig).toEqual({ maxOutputTokens: 8192 });
  });

  it('fetch 包装在无轴开启时原样返回底层 fetch', () => {
    const baseFetch = (async () => ({} as unknown as Response)) as unknown as typeof fetch;
    const wrapped = createGoogleRequestBodyShapingFetch({
      baseFetch,
      axes: {
        omitSampling: false,
        pinMaxOutputTokens: false,
        nativeReplay: true,
      },
    });
    expect(wrapped).toBe(baseFetch);
  });
});
