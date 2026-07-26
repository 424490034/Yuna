/**
 * @jest-environment node
 */
// info Gateway 用量归一化 Feature 单元测试
// info 覆盖 applies 门控、configureContext 注入 middleware、wrapStream 扁平用量归一化

import { gatewayUsageNormalizeFeature } from '../gatewayUsageNormalizeFeature';
import type { RequestScope } from '../scope';

// info 简化的插件形态
interface PluginLike {
  name: string;
  enforce?: string;
  configureContext?: (context: Record<string, unknown>) => void;
}

// info 简化的中间件形态
interface MiddlewareLike {
  specificationVersion: string;
  wrapStream: (opts: {
    doStream: () => Promise<{ stream: ReadableStream; response?: unknown }>;
  }) => Promise<{ stream: ReadableStream; response?: unknown }>;
}

// info 构建测试用 RequestScope
function makeScope(overrides: { sdkProviderId?: string } = {}): RequestScope {
  return {
    request: {},
    signal: undefined,
    model: {},
    provider: { id: overrides.sdkProviderId ?? 'gateway' },
    assistant: undefined,
    capabilities: undefined,
    sdkConfig: {
      providerId: overrides.sdkProviderId ?? 'gateway',
      providerSettings: {},
      modelId: 'm1',
    },
    endpointType: undefined,
    aiSdkProviderId: 'openai-compatible',
    mcpToolIds: new Set<string>(),
  } as RequestScope;
}

// info 从 feature 取出插件并触发 configureContext，返回注入的中间件
function getMiddleware(scope: RequestScope): MiddlewareLike {
  const plugins = gatewayUsageNormalizeFeature.contributeModelAdapters!(scope);
  const plugin = plugins[0] as PluginLike;
  const ctx: Record<string, unknown> = {};
  plugin.configureContext!(ctx);
  const middlewares = ctx.middlewares as MiddlewareLike[];
  return middlewares[0];
}

// info 构造可读流
function makeReadableStream(chunks: unknown[]): ReadableStream {
  return new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
}

// info 读取流全部 chunk
async function readAll(stream: ReadableStream): Promise<unknown[]> {
  const reader = stream.getReader();
  const out: unknown[] = [];
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    out.push(value);
  }
  return out;
}

describe('gatewayUsageNormalizeFeature', () => {
  // info 标识符
  it('name 应为 gateway-usage-normalize', () => {
    expect(gatewayUsageNormalizeFeature.name).toBe('gateway-usage-normalize');
  });

  // info providerId 为 gateway 时激活
  it('sdkConfig.providerId 为 gateway 时激活', () => {
    expect(gatewayUsageNormalizeFeature.applies!(makeScope({ sdkProviderId: 'gateway' }))).toBe(
      true,
    );
  });

  // info providerId 非 gateway 不激活
  it('sdkConfig.providerId 非 gateway 时不激活', () => {
    expect(gatewayUsageNormalizeFeature.applies!(makeScope({ sdkProviderId: 'openai' }))).toBe(
      false,
    );
  });

  // info 返回单个前置插件
  it('contributeModelAdapters 返回单个前置插件', () => {
    const plugins = gatewayUsageNormalizeFeature.contributeModelAdapters!(
      makeScope({ sdkProviderId: 'gateway' }),
    );
    expect(plugins).toHaveLength(1);
    const plugin = plugins[0] as PluginLike;
    expect(plugin.name).toBe('gateway-usage-normalize');
    expect(plugin.enforce).toBe('pre');
  });

  // info configureContext 向空上下文注入一个中间件
  it('configureContext 向空上下文注入一个中间件', () => {
    const scope = makeScope({ sdkProviderId: 'gateway' });
    const plugins = gatewayUsageNormalizeFeature.contributeModelAdapters!(scope);
    const plugin = plugins[0] as PluginLike;
    const ctx: Record<string, unknown> = {};
    plugin.configureContext!(ctx);
    const middlewares = ctx.middlewares as MiddlewareLike[];
    expect(Array.isArray(middlewares)).toBe(true);
    expect(middlewares).toHaveLength(1);
    expect(middlewares[0].specificationVersion).toBe('v3');
  });

  // info configureContext 在已有中间件基础上追加
  it('configureContext 在已有中间件基础上追加', () => {
    const scope = makeScope({ sdkProviderId: 'gateway' });
    const plugins = gatewayUsageNormalizeFeature.contributeModelAdapters!(scope);
    const plugin = plugins[0] as PluginLike;
    const existing: Record<string, unknown> = { name: 'prior' };
    const ctx: Record<string, unknown> = { middlewares: [existing] };
    plugin.configureContext!(ctx);
    const middlewares = ctx.middlewares as unknown[];
    expect(middlewares).toHaveLength(2);
    expect(middlewares[0]).toBe(existing);
  });

  // info wrapStream 将 finish chunk 的扁平用量归一化为嵌套结构
  it('wrapStream 将 finish chunk 的扁平用量归一化为嵌套结构', async () => {
    const middleware = getMiddleware(makeScope({ sdkProviderId: 'gateway' }));
    const flatUsage = {
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      reasoningTokens: 10,
      cachedInputTokens: 5,
    };
    const result = await middleware.wrapStream({
      doStream: async () => ({
        stream: makeReadableStream([{ type: 'finish', usage: flatUsage }]),
        response: {},
      }),
    });
    const output = await readAll(result.stream);
    const finishChunk = output[0] as { type: string; usage: Record<string, unknown> };
    expect(finishChunk.type).toBe('finish');
    // info inputTokens 被包装为对象
    expect(typeof finishChunk.usage.inputTokens).toBe('object');
    const inputTokens = finishChunk.usage.inputTokens as Record<string, unknown>;
    expect(inputTokens.total).toBe(100);
    expect(inputTokens.cacheRead).toBe(5);
    // info outputTokens 被包装为对象
    const outputTokens = finishChunk.usage.outputTokens as Record<string, unknown>;
    expect(outputTokens.total).toBe(50);
    expect(outputTokens.reasoning).toBe(10);
  });

  // info wrapStream 保留已是嵌套结构的用量
  it('wrapStream 保留已是嵌套结构的用量', async () => {
    const middleware = getMiddleware(makeScope({ sdkProviderId: 'gateway' }));
    const nestedUsage = {
      inputTokens: { total: 200, noCache: 100 },
      outputTokens: { total: 80, reasoning: 20 },
    };
    const result = await middleware.wrapStream({
      doStream: async () => ({
        stream: makeReadableStream([{ type: 'finish', usage: nestedUsage }]),
        response: {},
      }),
    });
    const output = await readAll(result.stream);
    const finishChunk = output[0] as { type: string; usage: Record<string, unknown> };
    // info 嵌套结构应原样透传
    expect(finishChunk.usage).toEqual(nestedUsage);
  });

  // info wrapStream 透传非 finish chunk
  it('wrapStream 透传非 finish chunk', async () => {
    const middleware = getMiddleware(makeScope({ sdkProviderId: 'gateway' }));
    const textChunk = { type: 'text-start', id: '1' };
    const result = await middleware.wrapStream({
      doStream: async () => ({
        stream: makeReadableStream([textChunk]),
        response: {},
      }),
    });
    const output = await readAll(result.stream);
    expect(output).toHaveLength(1);
    expect(output[0]).toEqual(textChunk);
  });

  // info wrapStream 在无 usage 字段时保留原 chunk
  it('wrapStream 在 finish chunk 无 usage 字段时保留原 chunk', async () => {
    const middleware = getMiddleware(makeScope({ sdkProviderId: 'gateway' }));
    const result = await middleware.wrapStream({
      doStream: async () => ({
        stream: makeReadableStream([{ type: 'finish' }]),
        response: {},
      }),
    });
    const output = await readAll(result.stream);
    expect(output).toHaveLength(1);
    expect(output[0]).toEqual({ type: 'finish' });
  });
});
