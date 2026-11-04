import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import {
  buildChatCompletionsBody,
  isReasoningModelFixedTemperature,
} from '../../core/nativeRequestBody';
import type { ModelCapabilities } from '../../core/types';
import {
  applyWireCompatAxesToCapabilities,
  resolveWireCompatAxes,
} from '../requestCompatPolicyCore';

// info 构造最小能力位（必填位集中补齐，用例只关心差异字段）
function buildCaps(overrides: Partial<ModelCapabilities> = {}): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
    ...overrides,
  };
}

// info 构造最小 V3 调用选项（仅 prompt 与输出上限参与 body 组装）
function buildCallOptions(
  prompt: LanguageModelV3Prompt,
  maxOutputTokens?: number,
): LanguageModelV3CallOptions {
  return {
    prompt,
    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
  } as unknown as LanguageModelV3CallOptions;
}

// info 最小 system + user 会话
function systemUserPrompt(systemText = 'you are a helper'): LanguageModelV3Prompt {
  return [
    { role: 'system', content: systemText },
    { role: 'user', content: 'hi' },
  ] as LanguageModelV3Prompt;
}

describe('字段兼容轴解析（requestCompatPolicyCore）', () => {
  test('deepseek 系：不支持 developer 角色、输出上限固定 max_tokens、流式 usage 缺省支持', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'deepseek-v4',
      vendorId: 'deepseek',
      apiProtocol: 'openai-completions',
    });
    expect(axes.supportsDeveloperRole).toBe(false);
    expect(axes.maxTokensField).toBe('max_tokens');
    // info 轴语义：仅声明与缺省的偏差，支持项不显式声明（undefined = 缺省支持）
    expect(axes.supportsUsageInStreaming).toBeUndefined();
  });

  test('zai/zhipu GLM 系：不支持 developer 角色', () => {
    for (const vendorId of ['zai', 'zhipu']) {
      const axes = resolveWireCompatAxes({
        modelId: 'glm-5.2',
        vendorId,
        apiProtocol: 'openai-completions',
      });
      expect(axes.supportsDeveloperRole).toBe(false);
    }
  });

  test('kimi/minimax/qwen 家族：不支持 developer 角色且输出上限走 max_tokens', () => {
    for (const [modelId, vendorId] of [
      ['kimi-k3', 'moonshot'],
      ['minimax-m2', 'minimax'],
      ['qwen3-max', 'qwen'],
    ] as const) {
      const axes = resolveWireCompatAxes({ modelId, vendorId, apiProtocol: 'openai-completions' });
      expect(axes.supportsDeveloperRole).toBe(false);
      expect(axes.maxTokensField).toBe('max_tokens');
    }
  });

  test('cerebras：流式 usage 不支持（省略 stream_options）', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'llama3.1-8b',
      vendorId: 'cerebras',
      apiProtocol: 'openai-completions',
    });
    expect(axes.supportsUsageInStreaming).toBe(false);
    expect(axes.supportsDeveloperRole).toBeUndefined();
  });

  test('openai 官方：支持 developer 角色（system→developer 依据）', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'o3',
      vendorId: 'openai',
      apiProtocol: 'openai-completions',
    });
    expect(axes.supportsDeveloperRole).toBe(true);
  });

  test('代理路由 id：按纯模型名命中家族规则', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'deepseek/deepseek-chat',
      vendorId: 'openrouter',
      apiProtocol: 'openai-completions',
    });
    expect(axes.supportsDeveloperRole).toBe(false);
    expect(axes.maxTokensField).toBe('max_tokens');
  });

  test('非 chat/completions 协议：不声明任何轴', () => {
    for (const apiProtocol of ['anthropic-messages', 'google-gemini', 'openai-responses']) {
      const axes = resolveWireCompatAxes({
        modelId: 'deepseek-v4',
        vendorId: 'deepseek',
        apiProtocol,
      });
      expect(axes).toEqual({});
    }
  });

  test('未知 vendor/模型：三轴全部缺省（行为不变前提）', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'some-unknown-model',
      vendorId: 'custom-abc',
      apiProtocol: 'openai-completions',
    });
    expect(axes.maxTokensField).toBeUndefined();
    expect(axes.supportsDeveloperRole).toBeUndefined();
    expect(axes.supportsUsageInStreaming).toBeUndefined();
  });

  test('能力位注入：命中矩阵时写入声明轴，且不改写原对象', () => {
    const hitCaps = buildCaps();
    const injected = applyWireCompatAxesToCapabilities(
      hitCaps,
      'deepseek-v4',
      'deepseek',
      'openai-completions',
    );
    expect(injected.maxTokensField).toBe('max_tokens');
    expect(injected.supportsDeveloperRole).toBe(false);
    // info deepseek 流式 usage 与缺省一致，不声明（undefined = 缺省支持）
    expect(injected.supportsUsageInStreaming).toBeUndefined();
    // info copy-on-write：原对象不被修改
    expect(hitCaps.maxTokensField).toBeUndefined();
  });

  test('能力位注入：未命中矩阵时原对象返回', () => {
    const missCaps = buildCaps({ contextWindow: 32_000 });
    expect(
      applyWireCompatAxesToCapabilities(missCaps, 'custom-x', 'custom-abc', 'openai-completions'),
    ).toBe(missCaps);
  });

  test('能力位注入：调用方显式声明优先于家族推断', () => {
    const explicit = buildCaps({
      maxTokensField: 'max_completion_tokens',
      supportsDeveloperRole: true,
    });
    const merged = applyWireCompatAxesToCapabilities(
      explicit,
      'deepseek-v4',
      'deepseek',
      'openai-completions',
    );
    expect(merged.maxTokensField).toBe('max_completion_tokens');
    expect(merged.supportsDeveloperRole).toBe(true);
  });
});

describe('请求体接线（buildChatCompletionsBody 消费三轴）', () => {
  test('maxTokensField 显式声明优先于推理模型启发式', () => {
    const body = buildChatCompletionsBody(
      'gateway-model',
      buildCallOptions(systemUserPrompt(), 4096),
      false,
      buildCaps({ maxTokensField: 'max_completion_tokens' }),
    );
    expect(body.max_completion_tokens).toBe(4096);
    expect(body.max_tokens).toBeUndefined();
  });

  test('maxTokensField=max_tokens：推理模型也按旧字段发送', () => {
    const body = buildChatCompletionsBody(
      'o3',
      buildCallOptions(systemUserPrompt(), 1024),
      false,
      buildCaps({ maxTokensField: 'max_tokens' }),
    );
    expect(body.max_tokens).toBe(1024);
    expect(body.max_completion_tokens).toBeUndefined();
  });

  test('未声明 maxTokensField：非推理模型走 max_tokens（历史行为）', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions(systemUserPrompt(), 2048),
      false,
      buildCaps(),
    );
    expect(body.max_tokens).toBe(2048);
    expect(body.max_completion_tokens).toBeUndefined();
  });

  test('未声明 maxTokensField：推理模型走 max_completion_tokens（历史行为）', () => {
    expect(isReasoningModelFixedTemperature('o3')).toBe(true);
    const body = buildChatCompletionsBody(
      'o3',
      buildCallOptions(systemUserPrompt(), 2048),
      false,
      buildCaps(),
    );
    expect(body.max_completion_tokens).toBe(2048);
    expect(body.max_tokens).toBeUndefined();
  });

  test('supportsDeveloperRole=true 且推理模型：system 消息以 developer 角色发送', () => {
    const body = buildChatCompletionsBody(
      'o3',
      buildCallOptions(systemUserPrompt()),
      false,
      buildCaps({ supportsDeveloperRole: true }),
    );
    const messages = body.messages as Array<{ role: string }>;
    expect(messages[0]?.role).toBe('developer');
  });

  test('supportsDeveloperRole=true 但非推理模型：保持 system 角色', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions(systemUserPrompt()),
      false,
      buildCaps({ supportsDeveloperRole: true }),
    );
    const messages = body.messages as Array<{ role: string }>;
    expect(messages[0]?.role).toBe('system');
  });

  test('supportsDeveloperRole=false：推理模型也保持 system 角色（deepseek 系行为）', () => {
    const body = buildChatCompletionsBody(
      'o3',
      buildCallOptions(systemUserPrompt()),
      false,
      buildCaps({ supportsDeveloperRole: false }),
    );
    const messages = body.messages as Array<{ role: string }>;
    expect(messages[0]?.role).toBe('system');
  });

  test('未声明 supportsDeveloperRole：保持 system 角色（逐位兼容）', () => {
    const body = buildChatCompletionsBody(
      'o3',
      buildCallOptions(systemUserPrompt()),
      false,
      buildCaps(),
    );
    const messages = body.messages as Array<{ role: string }>;
    expect(messages[0]?.role).toBe('system');
  });

  test('supportsUsageInStreaming=false：流式请求省略 stream_options', () => {
    const body = buildChatCompletionsBody(
      'llama3.1-8b',
      buildCallOptions(systemUserPrompt()),
      true,
      buildCaps({ supportsUsageInStreaming: false }),
    );
    expect(body.stream_options).toBeUndefined();
  });

  test('未声明 supportsUsageInStreaming：流式请求保留 stream_options.include_usage（历史行为）', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions(systemUserPrompt()),
      true,
      buildCaps(),
    );
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  test('非流式请求：无论能力位如何都不带 stream_options', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions(systemUserPrompt()),
      false,
      buildCaps({ supportsUsageInStreaming: true }),
    );
    expect(body.stream_options).toBeUndefined();
  });

  test('无能力信息（capabilities 缺省）：全部行为与历史一致', () => {
    const streamBody = buildChatCompletionsBody(
      'gpt-4.1',
      buildCallOptions(systemUserPrompt(), 512),
      true,
    );
    expect(streamBody.stream_options).toEqual({ include_usage: true });
    expect(streamBody.max_tokens).toBe(512);
    const messages = streamBody.messages as Array<{ role: string }>;
    expect(messages[0]?.role).toBe('system');
  });
});
