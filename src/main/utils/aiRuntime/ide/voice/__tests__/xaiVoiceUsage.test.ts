/**
 * xAI 语音用量映射测试
 * @jest-environment node
 */
import {
  mapXaiTranscriptionUsage,
  mapXaiVoiceUsage,
} from '../xaiVoiceUsage';

describe('xAI 语音用量映射', () => {
  it('读取 usage.seconds 与 token 字段', () => {
    expect(
      mapXaiVoiceUsage({
        input_tokens: 3,
        output_tokens: 5,
        total_tokens: 8,
        seconds: 12.5,
      }),
    ).toEqual({ input: 3, output: 5, totalTokens: 8, seconds: 12.5 });
  });

  it('缺失 token 时按 0 计且不伪造秒数', () => {
    expect(mapXaiVoiceUsage(undefined)).toEqual({
      input: 0,
      output: 0,
      totalTokens: 0,
    });
    expect(mapXaiVoiceUsage({ seconds: -1 })).toEqual({
      input: 0,
      output: 0,
      totalTokens: 0,
    });
  });

  it('转写用量：usage.seconds 优先于顶层 duration', () => {
    expect(mapXaiTranscriptionUsage({ seconds: 2 }, 9).seconds).toBe(2);
  });

  it('转写用量：缺失 usage.seconds 时回退 duration', () => {
    expect(mapXaiTranscriptionUsage(undefined, 1.62).seconds).toBe(1.62);
    expect(mapXaiTranscriptionUsage({}, '1.62').seconds).toBeUndefined();
  });
});
