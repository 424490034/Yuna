import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import { buildChatCompletionsBody } from '../../core/nativeRequestBody';
import { OPENAI_PROVIDER_MAX_OUTPUT_TOKENS } from '../../core/requestCompatCore';
import type { ModelCapabilities } from '../../core/types';

// info 本批兼容轴以可选位挂在能力对象上，测试按能力对象直接构造
interface CompatCaps extends ModelCapabilities {
  clampOutputToModelMax?: boolean;
  alwaysSendMaxTokens?: boolean;
  supportsSamplingParams?: boolean;
}

// info 最小能力位（必填位集中补齐，用例只关心差异字段）
function buildCaps(overrides: Partial<CompatCaps> = {}): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
    // info 保留温度范围，避免 sanitize 阶段误删 temperature 干扰断言
    temperatureRange: [0, 2],
    ...overrides,
  };
}

// info 构造最小调用选项（仅采样参数与输出上限参与 body 组装）
function buildCallOptions(overrides: Record<string, unknown> = {}): LanguageModelV3CallOptions {
  const prompt = [
    { role: 'system', content: 'you are a helper' },
    { role: 'user', content: 'hi' },
  ] as LanguageModelV3Prompt;
  return { prompt, ...overrides } as unknown as LanguageModelV3CallOptions;
}

describe('输出上限兼容轴（clamp-output-to-model-max / always-send-max-tokens）', () => {
  test('clampOutputToModelMax 为真：按模型真实上限放开全局 64k 钳制', () => {
    const caps = buildCaps({
      maxOutputTokens: 200_000,
      clampOutputToModelMax: true,
    });
    const body = buildChatCompletionsBody(
      'kimi-k3',
      buildCallOptions({ maxOutputTokens: 100_000 }),
      false,
      caps,
    );
    expect(body.max_tokens).toBe(100_000);
  });

  test('clampOutputToModelMax 为真但请求超出模型上限：收口到模型上限', () => {
    const caps = buildCaps({
      maxOutputTokens: 32_768,
      clampOutputToModelMax: true,
    });
    const body = buildChatCompletionsBody(
      'kimi-k3',
      buildCallOptions({ maxOutputTokens: 100_000 }),
      false,
      caps,
    );
    expect(body.max_tokens).toBe(32_768);
  });

  test('未声明兼容轴：仍按全局 64k 钳制（历史行为逐位一致）', () => {
    const caps = buildCaps({ maxOutputTokens: 200_000 });
    const body = buildChatCompletionsBody(
      'kimi-k3',
      buildCallOptions({ maxOutputTokens: 100_000 }),
      false,
      caps,
    );
    expect(body.max_tokens).toBe(OPENAI_PROVIDER_MAX_OUTPUT_TOKENS);
  });

  test('alwaysSendMaxTokens 为真且调用方未指定：按模型上限补齐输出上限', () => {
    const caps = buildCaps({
      maxOutputTokens: 32_768,
      alwaysSendMaxTokens: true,
    });
    const body = buildChatCompletionsBody('kimi-k3', buildCallOptions(), false, caps);
    expect(body.max_tokens).toBe(32_768);
  });

  test('未声明 alwaysSendMaxTokens 且调用方未指定：不带输出上限字段', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions(),
      false,
      buildCaps({ maxOutputTokens: 32_768 }),
    );
    expect(body.max_tokens).toBeUndefined();
    expect(body.max_completion_tokens).toBeUndefined();
  });
});

describe('采样参数兼容轴（supports-sampling-params）', () => {
  test('supportsSamplingParams 为假：移除 temperature 与 top_p', () => {
    const caps = buildCaps({ supportsSamplingParams: false });
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions({ temperature: 0.3, topP: 0.9 }),
      false,
      caps,
    );
    expect(body.temperature).toBeUndefined();
    expect(body.top_p).toBeUndefined();
  });

  test('未声明兼容轴：temperature 与 top_p 照常透传', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions({ temperature: 0.3, topP: 0.9 }),
      false,
      buildCaps(),
    );
    expect(body.temperature).toBe(0.3);
    expect(body.top_p).toBe(0.9);
  });

  test('supportsSamplingParams 为真：与未声明时行为一致', () => {
    const caps = buildCaps({ supportsSamplingParams: true });
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions({ temperature: 0.3, topP: 0.9 }),
      false,
      caps,
    );
    expect(body.temperature).toBe(0.3);
    expect(body.top_p).toBe(0.9);
  });
});
