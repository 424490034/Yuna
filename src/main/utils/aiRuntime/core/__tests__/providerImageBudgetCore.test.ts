/**
 * per-provider 图片字节预算单测
 *
 * 锁定三组语义：已知 provider 命中各自预算（仅自有宿主生效）、
 * 未知 provider / 非预算宿主回退全局保守值、请求体超限时保最新剔最旧的图片截断。
 */
import {
  GLOBAL_INLINE_IMAGE_BYTE_BUDGET,
  GLOBAL_REQUEST_BODY_BYTE_LIMIT,
  IMAGE_OMISSION_TEXT,
  REQUEST_ENVELOPE_BYTES,
  clampMessagesToImageBodyBudget,
  clampMessagesToImagePayloadLimits,
  reachesBudgetedHost,
  resolveInlineImageByteBudget,
  resolveProviderImageBudget,
  resolveRequestBodyByteLimit,
  type ImageBudgetMessageLike,
  type ProviderImageBudgetIdentity,
} from '../providerImageBudgetCore';

/** 构造 data URL 形态图片块（base64 载荷 size 字节） */
function imagePart(size: number): Record<string, unknown> {
  return { type: 'image', image: `data:image/png;base64,${'A'.repeat(size)}` };
}

/** 构造纯文本块 */
function textPart(text: string): Record<string, unknown> {
  return { type: 'text', text };
}

/** 构造带 file-data 图片的工具结果块 */
function toolResultPart(imageSize: number): Record<string, unknown> {
  return {
    type: 'tool-result',
    toolCallId: 'call-1',
    output: {
      type: 'content',
      value: [textPart('截图结果'), { type: 'file-data', data: 'A'.repeat(imageSize), mediaType: 'image/png' }],
    },
  };
}

/** 统计消息数组内全部图片 inline 字节（data URL 载荷 + file-data） */
function totalImageBytes(messages: readonly ImageBudgetMessageLike[]): number {
  let total = 0;
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content as ReadonlyArray<Record<string, unknown>>) {
      if (part.type === 'image' && typeof part.image === 'string' && part.image.startsWith('data:')) {
        total += part.image.length - part.image.indexOf(';base64,') - ';base64,'.length;
      }
      if (part.type === 'tool-result' && part.output && typeof part.output === 'object') {
        const value = (part.output as Record<string, unknown>).value;
        if (Array.isArray(value)) {
          for (const sub of value as ReadonlyArray<Record<string, unknown>>) {
            if (sub.type === 'file-data' && typeof sub.data === 'string') total += sub.data.length;
          }
        }
      }
    }
  }
  return total;
}

describe('resolveInlineImageByteBudget（AI1 预算解析）', () => {
  it('已知 provider 各自预算：anthropic 官方宿主返回 24MB', () => {
    expect(
      resolveInlineImageByteBudget({
        vendorId: 'anthropic',
        apiProtocol: 'anthropic-messages',
        baseUrl: 'https://api.anthropic.com/v1',
      }),
    ).toBe(24_000_000);
  });

  it('已知 provider 各自预算：deepseek 自有宿主返回 40MiB', () => {
    expect(
      resolveInlineImageByteBudget({ vendorId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1' }),
    ).toBe(41_943_040);
  });

  it('已知 provider 各自预算：factory-droid 自有宿主返回 3.5MB 内联与 4.5MB 请求体上限', () => {
    expect(
      resolveProviderImageBudget({
        vendorId: 'factory-droid',
        baseUrl: 'https://api.factory.ai/api/llm/a',
      }),
    ).toEqual({ inlineImageByteBudget: 3_500_000, requestBodyByteLimit: 4_500_000 });
  });

  it('已知 provider 各自预算：claude OAuth（custom + claude）按 anthropic 官方宿主识别', () => {
    expect(
      resolveInlineImageByteBudget({
        vendorId: 'custom',
        oauthProvider: 'claude',
        baseUrl: 'https://api.anthropic.com/v1',
      }),
    ).toBe(24_000_000);
  });

  it('已知 provider 各自预算：codex OAuth（custom + codex）返回 24MB', () => {
    expect(
      resolveInlineImageByteBudget({
        vendorId: 'custom',
        oauthProvider: 'codex',
        baseUrl: 'https://chatgpt.com/backend-api',
      }),
    ).toBe(24_000_000);
  });

  it('未知 provider 回退全局值：内联 4MB / 请求体 32MB', () => {
    const budget = resolveProviderImageBudget({ vendorId: 'zai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' });
    expect(budget.inlineImageByteBudget).toBe(GLOBAL_INLINE_IMAGE_BYTE_BUDGET);
    expect(budget.inlineImageByteBudget).toBe(4 * 1024 * 1024);
    expect(budget.requestBodyByteLimit).toBe(GLOBAL_REQUEST_BODY_BYTE_LIMIT);
    expect(budget.requestBodyByteLimit).toBe(32_000_000);
  });

  it('已知 provider 命中预算需同时满足协议限定：anthropic 走 openai 协议时回退全局', () => {
    expect(
      resolveInlineImageByteBudget({
        vendorId: 'anthropic',
        apiProtocol: 'openai-completions',
        baseUrl: 'https://api.anthropic.com/v1',
      }),
    ).toBe(GLOBAL_INLINE_IMAGE_BYTE_BUDGET);
  });

  it('已知 provider 在非预算宿主（自定义网关）回退全局保守值', () => {
    const budget = resolveProviderImageBudget({
      vendorId: 'deepseek',
      baseUrl: 'https://deepseek-proxy.example.com/v1',
    });
    expect(budget.inlineImageByteBudget).toBe(GLOBAL_INLINE_IMAGE_BYTE_BUDGET);
    expect(budget.requestBodyByteLimit).toBe(GLOBAL_REQUEST_BODY_BYTE_LIMIT);
  });

  it('缺省 baseUrl 视为抵达自有宿主（官方默认端点）', () => {
    expect(resolveInlineImageByteBudget({ vendorId: 'anthropic', apiProtocol: 'anthropic-messages' })).toBe(
      24_000_000,
    );
    expect(resolveInlineImageByteBudget({ vendorId: 'deepseek' })).toBe(41_943_040);
  });
});

describe('reachesBudgetedHost（AI2 预算宿主判定）', () => {
  it('官方端点宿主：命中官方 host 判定为预算宿主', () => {
    expect(
      reachesBudgetedHost({
        vendorId: 'anthropic',
        apiProtocol: 'anthropic-messages',
        baseUrl: 'https://api.anthropic.com/v1',
      }),
    ).toBe(true);
  });

  it('官方端点宿主：自定义网关判定为非预算宿主', () => {
    expect(
      reachesBudgetedHost({
        vendorId: 'anthropic',
        apiProtocol: 'anthropic-messages',
        baseUrl: 'https://claude-proxy.example.com/v1',
      }),
    ).toBe(false);
  });

  it('目录端点宿主：自有 host 命中、自定义网关不命中', () => {
    expect(reachesBudgetedHost({ vendorId: 'deepseek', baseUrl: 'https://api.deepseek.com/v1' })).toBe(true);
    expect(reachesBudgetedHost({ vendorId: 'deepseek', baseUrl: 'https://gateway.example.com/v1' })).toBe(false);
    expect(
      reachesBudgetedHost({ vendorId: 'factory-droid', baseUrl: 'https://api.eu.factory.ai/v1' }),
    ).toBe(true);
  });

  it('未知 provider 恒为非预算宿主', () => {
    expect(reachesBudgetedHost({ vendorId: 'zai', baseUrl: 'https://open.bigmodel.cn/api/paas/v4' })).toBe(false);
    expect(reachesBudgetedHost({ vendorId: 'ollama', baseUrl: 'http://localhost:11434/v1' })).toBe(false);
  });

  it('缺省 baseUrl 视为抵达自有宿主；非法 URL 判定为非预算宿主', () => {
    expect(reachesBudgetedHost({ vendorId: 'deepseek' })).toBe(true);
    expect(reachesBudgetedHost({ vendorId: 'deepseek', baseUrl: 'not-a-url' })).toBe(false);
  });
});

describe('clampMessagesToImageBodyBudget（AI4 请求体截断核心）', () => {
  const factoryIdentity: ProviderImageBudgetIdentity = {
    vendorId: 'factory-droid',
    baseUrl: 'https://api.factory.ai/api/llm/a',
  };

  it('多图请求体超限：最旧图片先剔除，最新 user 与最新工具结果图片保留，文本全量保留', () => {
    const size = 1_000_000;
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [textPart('旧图一'), imagePart(size)] },
      { role: 'user', content: [textPart('旧图二'), imagePart(size)] },
      { role: 'user', content: [textPart('旧图三'), imagePart(size)] },
      { role: 'tool', content: [toolResultPart(size)] },
      { role: 'user', content: [textPart('最新'), imagePart(size)] },
    ];
    const clamped = clampMessagesToImageBodyBudget(messages, factoryIdentity);
    expect(clamped).not.toBe(messages);
    expect(totalImageBytes(clamped)).toBeLessThanOrEqual(4_500_000 - REQUEST_ENVELOPE_BYTES);
    // info 文本全量保留
    expect(JSON.stringify(clamped)).toContain('旧图一');
    expect(JSON.stringify(clamped)).toContain('旧图二');
    expect(JSON.stringify(clamped)).toContain('旧图三');
    expect(JSON.stringify(clamped)).toContain('最新');
    // info 最新 user 与最新工具结果的图片保留（各 1 张）
    expect(totalImageBytes(clamped)).toBeGreaterThanOrEqual(2 * size);
    // info 被剔消息的文本块仍在
    expect(Array.isArray(clamped[0]?.content)).toBe(true);
    expect((clamped[0]?.content as ReadonlyArray<Record<string, unknown>>).some((p) => p.type === 'text')).toBe(
      true,
    );
  });

  it('图片-only 消息被剔空后补占位文本（防空消息被序列化层丢弃）', () => {
    const size = 2_000_000;
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [imagePart(size)] },
      { role: 'user', content: [imagePart(size)] },
      { role: 'user', content: [imagePart(size)] },
    ];
    const clamped = clampMessagesToImageBodyBudget(messages, factoryIdentity);
    const first = clamped[0]?.content as ReadonlyArray<Record<string, unknown>>;
    expect(first).toEqual([{ type: 'text', text: IMAGE_OMISSION_TEXT }]);
  });

  it('单图小请求零变化：原数组引用原样返回', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [textPart('看图'), imagePart(100_000)] },
    ];
    expect(clampMessagesToImageBodyBudget(messages, factoryIdentity)).toBe(messages);
  });

  it('无图片纯文本请求零变化且不触发序列化', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: '纯文本消息'.repeat(100_000) },
    ];
    expect(clampMessagesToImageBodyBudget(messages, factoryIdentity)).toBe(messages);
  });

  it('未知 provider 按全局 32MB 上限截断超大多图请求', () => {
    const identity: ProviderImageBudgetIdentity = { vendorId: 'zai' };
    const size = 1_000_000;
    const messages: ImageBudgetMessageLike[] = Array.from({ length: 34 }, (_, i) => ({
      role: 'user',
      content: [textPart(`图-${i}`), imagePart(size)],
    }));
    const clamped = clampMessagesToImageBodyBudget(messages, identity);
    expect(totalImageBytes(clamped)).toBeLessThanOrEqual(
      GLOBAL_REQUEST_BODY_BYTE_LIMIT - REQUEST_ENVELOPE_BYTES,
    );
    expect(totalImageBytes(messages)).toBe(34 * size);
    // info 原数组不被修改（copy-on-write）
    expect(messages[0]?.content).toEqual([textPart('图-0'), imagePart(size)]);
  });

  it('工具结果内层 file-data 超限时剔除旧工具图片并保留配对结构', () => {
    const size = 1_500_000;
    const messages: ImageBudgetMessageLike[] = [
      { role: 'tool', content: [toolResultPart(size)] },
      { role: 'tool', content: [toolResultPart(size)] },
      { role: 'tool', content: [toolResultPart(size)] },
    ];
    const clamped = clampMessagesToImageBodyBudget(messages, factoryIdentity);
    expect(totalImageBytes(clamped)).toBeLessThan(totalImageBytes(messages));
    // info tool-result 配对结构保留（外层块不删除）
    for (const message of clamped) {
      expect(Array.isArray(message.content)).toBe(true);
      expect((message.content as ReadonlyArray<Record<string, unknown>>)[0]?.type).toBe('tool-result');
    }
  });

  it('assistant 消息图片不计入预算也不参与剔除（模型输出不复读）', () => {
    const size = 1_000_000;
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [imagePart(size)] },
      { role: 'assistant', content: [textPart('产出'), imagePart(size)] },
    ];
    const clamped = clampMessagesToImageBodyBudget(messages, factoryIdentity);
    // info 仅 user 图片 1MB，远低于预算 → 原样返回
    expect(clamped).toBe(messages);
  });
});

describe('resolveRequestBodyByteLimit（请求体上限解析）', () => {
  it('factory-droid 自有宿主返回登记上限 4.5MB', () => {
    expect(resolveRequestBodyByteLimit({ vendorId: 'factory-droid', baseUrl: 'https://api.factory.ai/x' })).toBe(
      4_500_000,
    );
  });

  it('未登记请求体上限的已知 provider 回退全局上限', () => {
    expect(resolveRequestBodyByteLimit({ vendorId: 'anthropic', baseUrl: 'https://api.anthropic.com/v1' })).toBe(
      GLOBAL_REQUEST_BODY_BYTE_LIMIT,
    );
  });

  it('非预算宿主与未知 provider 均回退全局上限', () => {
    expect(resolveRequestBodyByteLimit({ vendorId: 'factory-droid', baseUrl: 'https://gw.example.com/x' })).toBe(
      GLOBAL_REQUEST_BODY_BYTE_LIMIT,
    );
    expect(resolveRequestBodyByteLimit({ vendorId: 'moonshot' })).toBe(GLOBAL_REQUEST_BODY_BYTE_LIMIT);
  });
});

describe('clampMessagesToImagePayloadLimits（端点单图字节上限）', () => {
  it('未声明上限时逐位返回原数组（零开销直通）', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [imagePart(10_000_000)] },
    ];
    expect(clampMessagesToImagePayloadLimits(messages, undefined)).toBe(messages);
  });

  it('全部图片在限额内时返回原数组引用（copy-on-write）', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [imagePart(1_000), textPart('描述')] },
    ];
    expect(clampMessagesToImagePayloadLimits(messages, 5_000_000)).toBe(messages);
  });

  it('超限图片块替换为占位文本且保留同消息其余内容', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [textPart('前文'), imagePart(6_000_000)] },
      { role: 'assistant', content: [textPart('回复')] },
    ];
    const clamped = clampMessagesToImagePayloadLimits(messages, 5_000_000);
    const first = clamped[0]?.content as ReadonlyArray<Record<string, unknown>>;
    expect(first).toHaveLength(1);
    expect(first[0]).toEqual({ type: 'text', text: '前文' });
    // info 未超限的后续消息逐位保留
    expect(clamped[1]).toBe(messages[1]);
  });

  it('图片全被剔除的消息补占位文本（防空 content 被序列化层丢弃）', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'user', content: [imagePart(6_000_000)] },
    ];
    const clamped = clampMessagesToImagePayloadLimits(messages, 5_000_000);
    expect(clamped[0]?.content).toEqual([{ type: 'text', text: IMAGE_OMISSION_TEXT }]);
  });

  it('工具结果内超限图片剔除后保留 tool-result 配对结构', () => {
    const messages: ImageBudgetMessageLike[] = [
      { role: 'tool', content: [toolResultPart(6_000_000)] },
    ];
    const clamped = clampMessagesToImagePayloadLimits(messages, 5_000_000);
    const first = clamped[0]?.content as ReadonlyArray<Record<string, unknown>>;
    expect(first[0]?.type).toBe('tool-result');
    expect((first[0] as { toolCallId: string }).toolCallId).toBe('call-1');
  });

  it('工具结果内 media 形态图片计入预算并可被剔除', () => {
    const messages: ImageBudgetMessageLike[] = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-media',
            output: {
              type: 'content',
              value: [
                textPart('截图结果'),
                { type: 'media', data: 'A'.repeat(6_000_000), mediaType: 'image/png' },
              ],
            },
          },
        ],
      },
    ];
    const clamped = clampMessagesToImagePayloadLimits(messages, 5_000_000);
    const first = clamped[0]?.content as ReadonlyArray<Record<string, unknown>>;
    const toolResult = first[0] as { output?: { value?: Array<Record<string, unknown>> } };
    expect(toolResult.output?.value?.map((block) => block.type)).toEqual(['text']);
  });
});
