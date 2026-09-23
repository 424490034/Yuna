import { buildChatCompletionsBody } from './nativeRequestBody';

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
