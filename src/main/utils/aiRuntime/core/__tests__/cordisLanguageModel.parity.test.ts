/**
 * @jest-environment node
 */
/**
 * cordisLanguageModel 请求面对等测试
 *
 * 锁定桥把 ai-sdk 调用参数映射为官方 GenerateOptions 的完整口径：
 * 工具声明与工具选择、思考档位解析、采样/输出参数、会话路由透传、
 * 思考档位提前校验与官方用量折算。
 */
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';

import {
  resetCordisLlmStreamSource,
  setCordisLlmStreamSource,
  type CordisLlmResolvedModelInfo,
  type CordisLlmStreamChunk,
  type CordisLlmStreamOptions,
} from '../cordisLlmBridgeTypes';
import { createCordisLanguageModel } from '../cordisLanguageModel';

/** 基础用户文本 prompt */
const TEXT_PROMPT: LanguageModelV3CallOptions['prompt'] = [
  { role: 'user', content: [{ type: 'text', text: 'ping' }] },
];

/** 已捕获的最近一次官方请求参数 */
let captured: CordisLlmStreamOptions | undefined;
/** resolveModelInfo 调用计数 */
let resolveCalls = 0;

/** 注入捕获型插件流源（可选带精确模型解析桩） */
function installSource(params?: {
  /** 流内 chunk 序列（缺省只发终态 stop） */
  chunks?: CordisLlmStreamChunk[];
  /** 精确模型解析桩 */
  resolveModelInfo?: (provider: string, model: string) => Promise<CordisLlmResolvedModelInfo>;
}): void {
  resolveCalls = 0;
  setCordisLlmStreamSource({
    llm: {
      stream: (options: CordisLlmStreamOptions) => {
        captured = options;
        const chunks = params?.chunks ?? [{ type: 'finish', reason: { kind: 'stop' } }];
        return (async function* (): AsyncGenerator<CordisLlmStreamChunk> {
          for (const chunk of chunks) {
            yield chunk;
          }
        })();
      },
      ...(params?.resolveModelInfo
        ? {
            resolveModelInfo: async (provider: string, model: string) => {
              resolveCalls += 1;
              return params.resolveModelInfo!(provider, model);
            },
          }
        : {}),
    },
  });
}

/** 读尽桥接流片段 */
async function readStreamParts(
  model: ReturnType<typeof createCordisLanguageModel>,
  options: LanguageModelV3CallOptions,
): Promise<LanguageModelV3StreamPart[]> {
  const result = await model.doStream(options);
  const parts: LanguageModelV3StreamPart[] = [];
  const reader = result.stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
  }
  return parts;
}

/** 构造带推理档位的精确模型信息 */
function modelInfoWithEfforts(ids: string[]): CordisLlmResolvedModelInfo {
  return {
    provider: 'acme',
    id: 'm1',
    name: 'M1',
    reasoning: { efforts: ids.map((id) => ({ id, name: id.toUpperCase() })) },
  };
}

afterEach(() => {
  resetCordisLlmStreamSource();
  captured = undefined;
});

describe('工具声明映射', () => {
  it('function 工具映射为官方 ToolSchema（inputSchema→parameters、description 缺省空串）', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      tools: [
        { type: 'function', name: 'read', inputSchema: { type: 'object' } },
        {
          type: 'function',
          name: 'write',
          description: '写入',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    });
    expect(captured?.tools).toEqual([
      { name: 'read', description: '', parameters: { type: 'object' } },
      { name: 'write', description: '写入', parameters: { type: 'object', properties: {} } },
    ]);
  });

  it('anthropic.deferLoading 还原为官方延迟加载声明', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      tools: [
        {
          type: 'function',
          name: 'lazy',
          inputSchema: { type: 'object' },
          providerOptions: { anthropic: { deferLoading: true } },
        },
      ],
    });
    expect(captured?.tools).toEqual([
      { name: 'lazy', description: '', parameters: { type: 'object' }, deferLoading: true },
    ]);
  });

  it('provider 工具跳过且无可用工具时不下发 tools', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      tools: [{ type: 'provider', id: 'x.y', name: 'prov', args: {} }],
    });
    expect(captured?.tools).toBeUndefined();
  });
});

describe('工具选择语义', () => {
  it('toolChoice none 时移除工具面（官方无强制契约，以不下发实现）', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      tools: [{ type: 'function', name: 'read', inputSchema: { type: 'object' } }],
      toolChoice: { type: 'none' },
    });
    expect(captured?.tools).toBeUndefined();
  });

  it('required 与指定工具保持工具面下发（不本地强制）', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      tools: [{ type: 'function', name: 'read', inputSchema: { type: 'object' } }],
      toolChoice: { type: 'tool', toolName: 'read' },
    });
    expect(captured?.tools?.map((tool) => tool.name)).toEqual(['read']);
  });
});

describe('采样与会话路由', () => {
  it('maxOutputTokens/temperature/stopSequences 映射到官方采样字段', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      maxOutputTokens: 2048,
      temperature: 0.3,
      stopSequences: ['END', 'STOP_ALL'],
    });
    expect(captured?.maxTokens).toBe(2048);
    expect(captured?.temperature).toBe(0.3);
    expect(captured?.stop).toEqual(['END', 'STOP_ALL']);
  });

  it('stopSequences 缺省时不下发 stop 字段', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      maxOutputTokens: 2048,
    });
    expect((captured as unknown as Record<string, unknown>).stop).toBeUndefined();
  });

  it('providerOptions.cordis 的会话路由透传', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { cordis: { sessionId: 'sess-1', purpose: 'judge' } },
    });
    expect(captured?.sessionId).toBe('sess-1');
    expect(captured?.purpose).toBe('judge');
  });

  it('无 cordis providerOptions 时不下发会话路由', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, { prompt: TEXT_PROMPT });
    expect(captured?.sessionId).toBeUndefined();
    expect(captured?.purpose).toBeUndefined();
  });
});

describe('思考档位解析', () => {
  it('openai.reasoningEffort 直接透传', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'medium' } },
    });
    expect(captured?.reasoningEffort).toBe('medium');
  });

  it('google thinkingConfig.thinkingLevel 直接透传', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { google: { thinkingConfig: { thinkingLevel: 'low', includeThoughts: true } } },
    });
    expect(captured?.reasoningEffort).toBe('low');
  });

  it('anthropic thinking.budgetTokens 按宿主产出比例折算档位', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { anthropic: { thinking: { type: 'enabled', budgetTokens: 13312 } } },
    });
    expect(captured?.reasoningEffort).toBe('high');
  });

  it('google thinkingBudget 数字按同一比例折算档位', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: {
        google: { thinkingConfig: { thinkingBudget: 8704, includeThoughts: true } },
      },
    });
    expect(captured?.reasoningEffort).toBe('medium');
  });

  it('旧 providerOptions.thinkingEffort 兜底且 openai 形态优先', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      // 旧顶层 thinkingEffort 为历史遗留形态，官方 providerOptions 类型面不含此键
      providerOptions: { openai: { reasoningEffort: 'low' }, thinkingEffort: 'max' } as unknown as LanguageModelV3CallOptions['providerOptions'],
    });
    expect(captured?.reasoningEffort).toBe('low');
  });

  it('服务等级等其他 provider 键不影响档位解析', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openrouter: { serviceTier: 'priority' } },
    });
    expect(captured?.reasoningEffort).toBeUndefined();
  });
});

describe('思考档位按模型能力折算（不提前判死）', () => {
  it('携带档位时调用精确模型解析并放行支持档位', async () => {
    installSource({ resolveModelInfo: async () => modelInfoWithEfforts(['off', 'low', 'medium', 'high']) });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'medium' } },
    });
    expect(resolveCalls).toBe(1);
    expect(captured?.reasoningEffort).toBe('medium');
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
  });

  it('档位不在模型 efforts 内时就近折算，不抛 UNSUPPORTED_REASONING_EFFORT', async () => {
    installSource({ resolveModelInfo: async () => modelInfoWithEfforts(['off', 'low', 'medium', 'high']) });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'xhigh' } },
    });
    expect(captured?.reasoningEffort).toBe('high');
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
  });

  it('模型无推理能力时不下发显式档位（走适配器缺省策略）', async () => {
    installSource({
      resolveModelInfo: async () => ({
        provider: 'acme',
        id: 'm1',
        name: 'M1',
      }),
    });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'high' } },
    });
    expect(captured?.reasoningEffort).toBeUndefined();
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
  });

  it('模型仅声明 off 档位时高思考档位降级为不下发', async () => {
    installSource({ resolveModelInfo: async () => modelInfoWithEfforts(['off']) });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'high' } },
    });
    expect(captured?.reasoningEffort).toBeUndefined();
  });

  it('未知档位词表不下发（不猜测映射到已声明档位）', async () => {
    installSource({ resolveModelInfo: async () => modelInfoWithEfforts(['low', 'high']) });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'turbo' } },
    });
    expect(captured?.reasoningEffort).toBeUndefined();
  });

  it('off 档位在 efforts 内时放行；模型不支持关闭时不下发', async () => {
    installSource({ resolveModelInfo: async () => modelInfoWithEfforts(['off', 'low']) });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'off' } },
    });
    expect(captured?.reasoningEffort).toBe('off');

    installSource({ resolveModelInfo: async () => modelInfoWithEfforts(['low', 'high']) });
    const model2 = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model2, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'off' } },
    });
    expect(captured?.reasoningEffort).toBeUndefined();
  });

  it('源未提供精确解析时跳过能力折算直接下发', async () => {
    installSource();
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'medium' } },
    });
    expect(resolveCalls).toBe(0);
    expect(captured?.reasoningEffort).toBe('medium');
  });

  it('精确解析失败时不下发档位并继续流（真实错误交给流层）', async () => {
    installSource({
      resolveModelInfo: async () => {
        throw new Error('模型目录不可用');
      },
    });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'high' } },
    });
    expect(captured?.reasoningEffort).toBeUndefined();
    expect(parts.some((part) => part.type === 'finish')).toBe(true);
  });

  it('cordis.thinkingLevel 表达显式 off/max 并优先于 openai 档位', async () => {
    installSource({ resolveModelInfo: async () => modelInfoWithEfforts(['off', 'low', 'medium', 'high', 'max']) });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'high' }, cordis: { thinkingLevel: 'max' } },
    });
    expect(captured?.reasoningEffort).toBe('max');

    const model2 = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model2, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'high' }, cordis: { thinkingLevel: 'off' } },
    });
    expect(captured?.reasoningEffort).toBe('off');

    const model3 = createCordisLanguageModel('acme', 'm1', 'Acme');
    await readStreamParts(model3, {
      prompt: TEXT_PROMPT,
      providerOptions: { openai: { reasoningEffort: 'high' }, cordis: { thinkingLevel: 'auto' } },
    });
    expect(captured?.reasoningEffort).toBeUndefined();
  });
});

describe('官方用量折算', () => {
  it('usage chunk 按官方口径折算（输入 disjoint、reasoning 输出子集）', async () => {
    installSource({
      chunks: [
        {
          type: 'usage',
          usage: {
            inputTokens: 10,
            outputTokens: 5,
            totalTokens: 38,
            cacheReadTokens: 20,
            cacheWriteTokens: 3,
            reasoningTokens: 2,
          },
        },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    });
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model, { prompt: TEXT_PROMPT });
    const finish = parts.find((part) => part.type === 'finish');
    expect(finish && finish.type === 'finish' ? finish.usage : undefined).toEqual({
      inputTokens: { total: 33, noCache: 10, cacheRead: 20, cacheWrite: 3 },
      outputTokens: { total: 5, text: 3, reasoning: 2 },
    });
  });
});
