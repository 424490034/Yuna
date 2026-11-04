/**
 * Provider compat 测试：tool_stream 仅对 GLM 推理档开启，非推理档保持关闭。
 * 回归目标：flash/air 等模型带工具时不应被注入 tool_stream，避免网关缓冲工具调用。
 */

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';
import { prepareRuntimeExtraParams } from '../providerCompatRuntime';
import { wrapZaiRequestBody } from '../providerStreamCompat';
import type {
  AiRuntimeProviderCompatContext,
  ProviderPrepareExtraParamsContext,
  ProviderWrapRequestBodyContext,
} from '../providerCompatTypes';

/** 构造 compat 上下文 */
function makeContext(overrides: {
  modelId: string;
  family?: AiRuntimeProviderCompatContext['family'];
  stream?: boolean;
  tools?: unknown[];
  toolStream?: unknown;
}): ProviderPrepareExtraParamsContext {
  const family = overrides.family ?? 'zai';
  return {
    compatContext: {
      providerKey: 'test-provider',
      vendorId: 'custom',
      modelId: overrides.modelId,
      apiProtocol: 'openai-completions',
      baseUrl: 'https://example.invalid/v1',
      family,
    },
    body: {
      ...(overrides.tools === undefined ? { tools: [{}] } : { tools: overrides.tools }),
      ...(overrides.toolStream === undefined ? {} : { tool_stream: overrides.toolStream }),
    },
    stream: overrides.stream ?? true,
    options: {} as LanguageModelV3CallOptions,
    reasoningEffort: 'high',
  };
}

describe('prepareRuntimeExtraParams · tool_stream 门控', () => {
  it('GLM-5.3 推理档开启 tool_stream', () => {
    expect(prepareRuntimeExtraParams(makeContext({ modelId: 'glm-5.3' }))).toEqual({
      tool_stream: true,
    });
  });

  it('GLM-5.2 推理档开启 tool_stream', () => {
    expect(prepareRuntimeExtraParams(makeContext({ modelId: 'zai-org/glm-5.2' }))).toEqual({
      tool_stream: true,
    });
  });

  it('GLM-5.3-flash 非推理档不注入 tool_stream', () => {
    expect(prepareRuntimeExtraParams(makeContext({ modelId: 'glm-5.3-flash' }))).toEqual({});
  });

  it('GLM air 非推理档不注入 tool_stream', () => {
    expect(prepareRuntimeExtraParams(makeContext({ modelId: 'glm-5.2-air' }))).toEqual({});
  });

  it('非 GLM 模型不注入 tool_stream', () => {
    expect(
      prepareRuntimeExtraParams(
        makeContext({ modelId: 'deepseek-v4.1-flash', family: 'deepseek' }),
      ),
    ).toEqual({});
  });

  it('无工具或非流式请求不注入 tool_stream', () => {
    expect(prepareRuntimeExtraParams(makeContext({ modelId: 'glm-5.3', tools: [] }))).toEqual({});
    expect(
      prepareRuntimeExtraParams(makeContext({ modelId: 'glm-5.3', stream: false })),
    ).toEqual({});
  });

  it('调用方显式设置 tool_stream 时不覆盖', () => {
    expect(
      prepareRuntimeExtraParams(makeContext({ modelId: 'glm-5.3', toolStream: false })),
    ).toEqual({});
  });
});

/** 构造请求体兼容包装上下文 */
function makeWrapContext(
  modelId: string,
  reasoningEffort: string | undefined,
  body: Record<string, unknown>,
): ProviderWrapRequestBodyContext {
  return {
    compatContext: {
      providerKey: 'test-provider',
      vendorId: 'custom',
      modelId,
      apiProtocol: 'openai-completions',
      baseUrl: 'https://example.invalid/v1',
      family: 'zai',
    },
    body,
    stream: true,
    options: {} as LanguageModelV3CallOptions,
    reasoningEffort,
  };
}

describe('wrapZaiRequestBody · GLM-5.2/5.3 reasoning_effort 保留', () => {
  it('GLM-5.3-flash 开启思考时发送 thinking.enabled + reasoning_effort', () => {
    const wrapped = wrapZaiRequestBody(
      makeWrapContext('glm-5.3-flash', 'low', { reasoning_effort: 'low' }),
    );
    expect(wrapped.reasoning_effort).toBe('low');
    expect(wrapped.thinking).toEqual({ type: 'enabled' });
  });

  it('GLM-5.3 在请求体缺失时补写 reasoning_effort 并开启 thinking', () => {
    const wrapped = wrapZaiRequestBody(makeWrapContext('glm-5.3', 'high', {}));
    expect(wrapped.reasoning_effort).toBe('high');
    expect(wrapped.thinking).toEqual({ type: 'enabled' });
  });

  it('thinking 显式关闭时删除 reasoning_effort 并发送 disabled', () => {
    const wrapped = wrapZaiRequestBody(
      makeWrapContext('glm-5.3-flash', 'off', { reasoning_effort: 'low' }),
    );
    expect(wrapped.reasoning_effort).toBeUndefined();
    expect(wrapped.thinking).toEqual({ type: 'disabled' });
  });

  it('非 GLM 模型仍删除 reasoning_effort（避免误发）', () => {
    const wrapped = wrapZaiRequestBody(
      makeWrapContext('deepseek-v4.1-flash', 'low', { reasoning_effort: 'low' }),
    );
    expect(wrapped.reasoning_effort).toBeUndefined();
  });

  it('preserveThinking 请求保留历史思考并发送 enabled', () => {
    const wrapped = wrapZaiRequestBody(
      makeWrapContext('glm-5.3-flash', 'low', { preserveThinking: true }),
    );
    expect(wrapped.thinking).toEqual({ type: 'enabled', clear_thinking: false });
  });

  it('thinking 档位缺省（off）时 GLM 显式 disabled，避免端点默认思考', () => {
    const wrapped = wrapZaiRequestBody(makeWrapContext('glm-5.3-flash', undefined, {}));
    expect(wrapped.thinking).toEqual({ type: 'disabled' });
    expect(wrapped.reasoning_effort).toBeUndefined();
  });

  it('非 GLM 档位缺省时不注入 thinking disabled', () => {
    const wrapped = wrapZaiRequestBody(makeWrapContext('deepseek-v4.1-flash', undefined, {}));
    expect(wrapped.thinking).toBeUndefined();
  });
});
