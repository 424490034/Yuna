import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';
import { buildChatCompletionsBody } from './nativeRequestBody';
import type { ModelCapabilities } from './types';

/** 构造最小可用的调用选项（prompt 空数组即可满足类型） */
function makeOptions() {
  return { prompt: [] };
}

/** buildChatCompletionsBody 的 stream_options 门控：仅流式且开关开启时携带 */
describe('buildChatCompletionsBody stream_options gating', () => {
  it('includes stream_options with include_usage when streaming and flag defaults true', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), true);
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  it('includes stream_options when streaming and flag explicitly true', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), true, undefined, true);
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  it('omits stream_options entirely when streaming and flag is false', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), true, undefined, false);
    expect(body.stream_options).toBeUndefined();
  });

  it('keeps non-streaming behavior unchanged without stream_options', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), false, undefined, false);
    expect(body.stream_options).toBeUndefined();
    expect(body.stream).toBe(false);
  });
});

/** 构造带一张图片的用户消息 */
function makeImageOptions(): LanguageModelV3CallOptions {
  return {
    prompt: [
      {
        role: 'user',
        content: [
          { type: 'text', text: '看图' },
          { type: 'file', mediaType: 'image/png', data: 'AAAA' },
        ],
      },
    ],
  };
}

/** 视觉能力守卫：非视觉模型丢弃图片并以占位文本告知，视觉模型保持 image_url */
describe('buildChatCompletionsBody 视觉效果守卫', () => {
  it('非视觉模型：图片不内联且追加省略占位', () => {
    const body = buildChatCompletionsBody(
      'text-model',
      makeImageOptions(),
      false,
      { supportsVision: false } as ModelCapabilities,
    );
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(typeof messages[0]?.content).toBe('string');
    expect(String(messages[0]?.content)).toContain('看图');
    expect(String(messages[0]?.content)).toContain('image omitted');
  });

  it('视觉模型：图片内联为 image_url 且无占位', () => {
    const body = buildChatCompletionsBody(
      'vision-model',
      makeImageOptions(),
      false,
      { supportsVision: true } as ModelCapabilities,
    );
    const messages = body.messages as Array<{
      role: string;
      content: Array<Record<string, unknown>>;
    }>;
    expect(Array.isArray(messages[0]?.content)).toBe(true);
    expect(JSON.stringify(messages[0]?.content)).toContain('image_url');
    expect(JSON.stringify(messages[0]?.content)).not.toContain('image omitted');
  });
});
