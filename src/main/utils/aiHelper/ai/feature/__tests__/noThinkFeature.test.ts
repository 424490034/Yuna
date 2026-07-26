/**
 * @jest-environment node
 */
// info noThink Feature 单元测试
// info 覆盖 applies 门控、/no_think 后缀追加、避免重复追加、非 user 消息跳过

import { noThinkFeature } from '../noThinkFeature';
import type { RequestScope } from '../scope';

// info 简化的插件形态，便于在测试中调用钩子
interface PluginLike {
  name: string;
  transformParams?: (params: unknown, context: unknown) => unknown;
}

// info 构建测试用 RequestScope
function makeScope(overrides: {
  providerId?: string;
  sdkProviderId?: string;
  mcpToolIds?: string[];
  clearProviderId?: boolean;
} = {}): RequestScope {
  return {
    request: {},
    signal: undefined,
    model: {},
    provider: { id: overrides.clearProviderId ? undefined : overrides.providerId ?? 'ovms' },
    assistant: undefined,
    capabilities: undefined,
    sdkConfig: {
      providerId: overrides.sdkProviderId ?? overrides.providerId ?? 'ovms',
      providerSettings: {},
      modelId: 'm1',
    },
    endpointType: undefined,
    aiSdkProviderId: 'openai-compatible',
    mcpToolIds: new Set(overrides.mcpToolIds ?? ['mcp__a__b']),
  } as RequestScope;
}

// info 从 feature 取出插件并断言为可调用形态
function getPlugin(scope: RequestScope): PluginLike {
  const plugins = noThinkFeature.contributeModelAdapters!(scope);
  return plugins[0] as PluginLike;
}

// info 调用 transformParams 并返回 prompt 字段
function transformPrompt(
  prompt: unknown,
  scope: RequestScope,
): Array<{ role: string; content: Array<{ type: string; text?: string }> }> {
  const plugin = getPlugin(scope);
  const fn = plugin.transformParams!;
  const result = fn({ prompt }, undefined) as {
    prompt: Array<{ role: string; content: Array<{ type: string; text?: string }> }>;
  };
  return result.prompt;
}

describe('noThinkFeature', () => {
  // info 标识符
  it('name 应为 no-think', () => {
    expect(noThinkFeature.name).toBe('no-think');
  });

  // info OVMS 且存在 MCP 工具时激活
  it('OVMS 且存在 MCP 工具时激活', () => {
    expect(
      noThinkFeature.applies!(makeScope({ providerId: 'ovms', mcpToolIds: ['mcp__a'] })),
    ).toBe(true);
  });

  // info OVMS 但无 MCP 工具时不激活
  it('OVMS 但无 MCP 工具时不激活', () => {
    expect(
      noThinkFeature.applies!(makeScope({ providerId: 'ovms', mcpToolIds: [] })),
    ).toBe(false);
  });

  // info 非 OVMS 不激活
  it('非 OVMS Provider 不激活', () => {
    expect(
      noThinkFeature.applies!(makeScope({ providerId: 'openai', mcpToolIds: ['mcp__a'] })),
    ).toBe(false);
  });

  // info provider.id 缺失时回退到 sdkConfig.providerId
  it('provider.id 缺失时回退到 sdkConfig.providerId', () => {
    const scope = makeScope({
      sdkProviderId: 'ovms',
      mcpToolIds: ['mcp__a'],
      clearProviderId: true,
    });
    expect(noThinkFeature.applies!(scope)).toBe(true);
  });

  // info 为 user 消息的最后一个 text 追加 /no_think
  it('为 user 消息追加 /no_think 后缀', () => {
    const prompt = transformPrompt(
      [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
      makeScope({ providerId: 'ovms' }),
    );
    expect(prompt[0].content[0].text).toBe('hello /no_think');
  });

  // info 已存在 /no_think 时不重复追加
  it('已存在 /no_think 时不重复追加', () => {
    const prompt = transformPrompt(
      [{ role: 'user', content: [{ type: 'text', text: 'hello /no_think' }] }],
      makeScope({ providerId: 'ovms' }),
    );
    expect(prompt[0].content[0].text).toBe('hello /no_think');
  });

  // info assistant 消息不追加后缀
  it('assistant 消息不追加后缀', () => {
    const prompt = transformPrompt(
      [{ role: 'assistant', content: [{ type: 'text', text: 'hi' }] }],
      makeScope({ providerId: 'ovms' }),
    );
    expect(prompt[0].content[0].text).toBe('hi');
  });

  // info content 非 text 类型不追加
  it('content 非 text 类型不追加', () => {
    const prompt = transformPrompt(
      [{ role: 'user', content: [{ type: 'image', image: 'data' }] }],
      makeScope({ providerId: 'ovms' }),
    );
    expect(prompt[0].content[0]).toEqual({ type: 'image', image: 'data' });
  });

  // info 多段 content 仅最后一段 text 追加
  it('多段 content 仅最后一段 text 追加后缀', () => {
    const prompt = transformPrompt(
      [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'first' },
            { type: 'text', text: 'second' },
          ],
        },
      ],
      makeScope({ providerId: 'ovms' }),
    );
    expect(prompt[0].content[0].text).toBe('first');
    expect(prompt[0].content[1].text).toBe('second /no_think');
  });

  // info prompt 非数组时原样返回
  it('prompt 非数组时原样返回', () => {
    const plugin = getPlugin(makeScope({ providerId: 'ovms' }));
    const result = plugin.transformParams!({ prompt: 'not-array' }, undefined);
    expect(result).toEqual({ prompt: 'not-array' });
  });

  // info 无 prompt 字段时原样返回
  it('无 prompt 字段时原样返回', () => {
    const plugin = getPlugin(makeScope({ providerId: 'ovms' }));
    const result = plugin.transformParams!({ other: 1 }, undefined);
    expect(result).toEqual({ other: 1 });
  });

  // info contributeModelAdapters 返回单个插件
  it('contributeModelAdapters 返回单个插件', () => {
    const plugins = noThinkFeature.contributeModelAdapters!(makeScope({ providerId: 'ovms' }));
    expect(plugins).toHaveLength(1);
    expect((plugins[0] as PluginLike).name).toBe('no-think');
  });
});
