/**
 * Responses 请求体思考回放测试 — 思考项输入重建 + 密文 include 门控
 */
import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import { buildResponsesBody, toResponsesInput } from '../nativeResponsesRequestBody';
import { resolveModelCapabilities } from '../modelCapabilities';

/** 流式捕获落库的思考项整项 JSON（含 id 与密文） */
const reasoningItem = {
  type: 'reasoning',
  id: 'rs_1',
  encrypted_content: 'enc_blob',
  summary: [{ type: 'summary_text', text: '推理摘要' }],
};

/** 含可回放思考项的 assistant 消息（签名槽为整项 JSON） */
const assistantWithReplay = {
  role: 'assistant',
  content: [
    {
      type: 'reasoning',
      text: '推理摘要',
      providerOptions: { anthropic: { signature: JSON.stringify(reasoningItem) } },
    },
    { type: 'text', text: '答复' },
  ],
} as unknown as LanguageModelV3Prompt[number];

/** 签名槽为 Anthropic 不透明签名（非 JSON）的 assistant 消息 */
const assistantWithAnthropicSig = {
  role: 'assistant',
  content: [
    {
      type: 'reasoning',
      text: '思考原文',
      providerOptions: { anthropic: { signature: 'sig_abc123==' } },
    },
    { type: 'text', text: '答复' },
  ],
} as unknown as LanguageModelV3Prompt[number];

/** 签名槽为非 reasoning 类型 JSON（不构造残缺/错类思考项） */
const assistantWithWrongTypeJson = {
  role: 'assistant',
  content: [
    {
      type: 'reasoning',
      text: '思考原文',
      providerOptions: { anthropic: { signature: '{"type":"function_call"}' } },
    },
    { type: 'text', text: '答复' },
  ],
} as unknown as LanguageModelV3Prompt[number];

/** 最小调用参数（buildResponsesBody 仅消费可选字段） */
const opts = (prompt: LanguageModelV3Prompt): LanguageModelV3CallOptions =>
  ({ prompt }) as LanguageModelV3CallOptions;

describe('工具结果新字段透传', () => {
  it('JSON 工具结果中的 shell/fetch 新字段原样进入 function_call_output', () => {
    const prompt = [
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: '{}' }],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_1',
            toolName: 'read',
            output: {
              type: 'json',
              value: {
                movedCwd: true,
                errexit: false,
                nextSkip: 100,
                strategy: 'local',
                verdict: 'wall',
                wall: true,
              },
            },
          },
        ],
      },
    ] as unknown as LanguageModelV3Prompt;
    const { input } = toResponsesInput(prompt, { replayReasoningItems: false });
    const toolOutput = input.find((item) => item.type === 'function_call_output') as
      | { output?: string }
      | undefined;
    expect(toolOutput?.output).toContain('"movedCwd":true');
    expect(toolOutput?.output).toContain('"errexit":false');
    expect(toolOutput?.output).toContain('"nextSkip":100');
    expect(toolOutput?.output).toContain('"strategy":"local"');
    expect(toolOutput?.output).toContain('"verdict":"wall"');
    expect(toolOutput?.output).toContain('"wall":true');
  });
});

describe('toResponsesInput（思考项回放）', () => {
  it('整项 JSON 签名 → 重建 reasoning 输入项并置于响应消息之前', () => {
    const { input } = toResponsesInput([assistantWithReplay], { replayReasoningItems: true });
    expect(input).toHaveLength(2);
    expect(input[0]).toEqual(reasoningItem);
    expect(input[1]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
  });

  it('Anthropic 不透明签名（非 JSON）→ 跳过思考项，响应消息照常', () => {
    const { input } = toResponsesInput([assistantWithAnthropicSig], { replayReasoningItems: true });
    expect(input).toHaveLength(1);
    expect(input[0]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
  });

  it('签名 JSON 非 reasoning 类型 → 跳过', () => {
    const { input } = toResponsesInput([assistantWithWrongTypeJson], { replayReasoningItems: true });
    expect(input).toHaveLength(1);
    expect(input[0]).not.toHaveProperty('type', 'reasoning');
  });
});

describe('buildResponsesBody（思考密文 include 门控）', () => {
  it('openai vendor → 携带 include 请求思考密文', () => {
    const body = buildResponsesBody('gpt-5', opts([]), true, 'openai');
    expect(body.include).toEqual(['reasoning.encrypted_content']);
  });

  it('未声明密文能力的 vendor → 不带 include（未知端点该枚举会 400）', () => {
    const body = buildResponsesBody('glm-4.6', opts([]), true, 'zhipu');
    expect(body).not.toHaveProperty('include');
    const noVendor = buildResponsesBody('gpt-5', opts([]), true);
    expect(noVendor).not.toHaveProperty('include');
  });

  it('未声明密文能力的端点 → 思考项整体不回放（防切换端点被输入形态拒绝）', () => {
    const body = buildResponsesBody('glm-4.6', opts([assistantWithReplay]), true, 'zhipu');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.some((item) => item.type === 'reasoning')).toBe(false);
    expect(input[0]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
  });

  it('思考回放输入项照常进入请求体 input', () => {
    const body = buildResponsesBody('gpt-5', opts([assistantWithReplay]), false, 'openai');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input[0]).toEqual(reasoningItem);
  });
});

describe('resolveModelCapabilities（密文请求能力位）', () => {
  it('官方 OpenAI vendor 默认声明密文请求', () => {
    expect(resolveModelCapabilities('gpt-5', 'openai').requestsReasoningEncryptedContent).toBe(true);
  });

  it('第三方 vendor 不默认声明', () => {
    expect(
      resolveModelCapabilities('glm-4.6', 'zhipu').requestsReasoningEncryptedContent,
    ).toBeUndefined();
    expect(
      resolveModelCapabilities('deepseek-chat', 'deepseek').requestsReasoningEncryptedContent,
    ).toBeUndefined();
  });
});

describe('toResponsesInput（必回放合成占位）', () => {
  /** 仅工具调用的响应轮（无思考、无正文） */
  const assistantToolTurn = {
    role: 'assistant',
    content: [
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
    ],
  } as unknown as LanguageModelV3Prompt[number];

  /** 仅正文的响应轮 */
  const assistantTextTurn = {
    role: 'assistant',
    content: [{ type: 'text', text: '答复' }],
  } as unknown as LanguageModelV3Prompt[number];

  /** 带存证正文但签名为 Anthropic 不透明形态（不可解析为思考项） */
  const assistantCarriedTurn = {
    role: 'assistant',
    content: [
      { type: 'reasoning', text: '存证思考', providerOptions: { anthropic: { signature: 'sig_abc' } } },
      { type: 'text', text: '答复' },
    ],
  } as unknown as LanguageModelV3Prompt[number];

  const requiresAll = { replayReasoningItems: true, requiresReasoningItem: 'allTurns' as const };

  it('allTurns：缺思考项的产出轮 → 轮首合成占位（无存证正文用非空占位）', () => {
    const { input } = toResponsesInput([assistantToolTurn], requiresAll);
    expect(input[0]).toEqual({
      type: 'reasoning',
      summary: [],
      content: [{ type: 'reasoning_text', text: 'reasoning unavailable' }],
    });
    expect(input[1]).toHaveProperty('type', 'function_call');
  });

  it('allTurns：不可解析签名的存证正文 → 占位携带该正文（原生项不发）', () => {
    const { input } = toResponsesInput([assistantCarriedTurn], requiresAll);
    expect(input[0]).toEqual({
      type: 'reasoning',
      summary: [],
      content: [{ type: 'reasoning_text', text: '存证思考' }],
    });
    expect(input[1]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
    expect(input.some((item) => item.type === 'reasoning')).toBe(true);
    expect(input).toHaveLength(2);
  });

  it('toolTurns：非工具轮不合成', () => {
    const { input } = toResponsesInput([assistantTextTurn], {
      replayReasoningItems: true,
      requiresReasoningItem: 'toolTurns',
    });
    expect(input).toHaveLength(1);
    expect(input[0]).not.toHaveProperty('type', 'reasoning');
  });

  it('toolTurns：工具轮合成', () => {
    const { input } = toResponsesInput([assistantToolTurn], {
      replayReasoningItems: true,
      requiresReasoningItem: 'toolTurns',
    });
    expect(input[0]).toHaveProperty('type', 'reasoning');
  });

  it('未开启必回放 → 不合成（既有回放行为不变）', () => {
    const { input } = toResponsesInput([assistantToolTurn], { replayReasoningItems: true });
    expect(input).toHaveLength(1);
    expect(input[0]).toHaveProperty('type', 'function_call');
  });

  it('空轮（无任何产出）不合成', () => {
    const emptyTurn = {
      role: 'assistant',
      content: [],
    } as unknown as LanguageModelV3Prompt[number];
    const { input } = toResponsesInput([emptyTurn], requiresAll);
    expect(input).toHaveLength(0);
  });

  it('必文填充：summary-only 原生项 → content 补 summary 正文', () => {
    const summaryOnly = JSON.stringify({
      type: 'reasoning',
      id: 'rs_1',
      summary: [{ type: 'summary_text', text: '摘要正文' }],
    });
    const turn = {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'x', providerOptions: { anthropic: { signature: summaryOnly } } },
        { type: 'text', text: '答复' },
      ],
    } as unknown as LanguageModelV3Prompt[number];
    const { input } = toResponsesInput([turn], requiresAll);
    expect(input[0]).toEqual({
      type: 'reasoning',
      id: 'rs_1',
      summary: [{ type: 'summary_text', text: '摘要正文' }],
      content: [{ type: 'reasoning_text', text: '摘要正文' }],
    });
  });

  it('必文填充：携带密文的原生项 → 原样回放不改写', () => {
    const encrypted = JSON.stringify({
      type: 'reasoning',
      id: 'rs_2',
      encrypted_content: 'enc_blob',
      summary: [{ type: 'summary_text', text: '摘要' }],
    });
    const turn = {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'x', providerOptions: { anthropic: { signature: encrypted } } },
        { type: 'text', text: '答复' },
      ],
    } as unknown as LanguageModelV3Prompt[number];
    const { input } = toResponsesInput([turn], requiresAll);
    expect(input[0]).not.toHaveProperty('content');
    expect(input[0]).toHaveProperty('encrypted_content', 'enc_blob');
    expect(input.some((item) => item.type === 'reasoning' && item.content !== undefined)).toBe(
      false,
    );
  });
});

describe('buildResponsesBody（必回放派生）', () => {
  /** 工具调用响应轮（缺思考项） */
  const assistantToolTurn = {
    role: 'assistant',
    content: [
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: {} },
    ],
  } as unknown as LanguageModelV3Prompt[number];

  it('deepseek 模型 + 协议端点双声明（requires+requests）→ allTurns 合成生效', () => {
    // info 组合场景：深Seek 模型经 responses 协议的自定义端点（模型规则给 requires，openai vendor 给 requests）
    const body = buildResponsesBody('deepseek-chat', opts([assistantToolTurn]), false, 'openai');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input[0]).toHaveProperty('type', 'reasoning');
    expect(input[1]).toHaveProperty('type', 'function_call');
  });

  it('openai 原生（仅 requests 无 requires）→ 不合成', () => {
    const body = buildResponsesBody('gpt-5', opts([assistantToolTurn]), false, 'openai');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.some((item) => item.type === 'reasoning')).toBe(false);
    expect(input[0]).toHaveProperty('type', 'function_call');
  });

  it('未声明 requests 的端点 → 即使有 requires 也不合成（防不认识的输入形态）', () => {
    const body = buildResponsesBody('deepseek-chat', opts([assistantToolTurn]), false, 'deepseek');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.some((item) => item.type === 'reasoning')).toBe(false);
  });
});

describe('buildResponsesBody（上游参数兼容）', () => {
  it('gpt-6 系推理模型 → 不携带 temperature（上游 400 Unsupported parameter）', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        temperature: 0.7,
        topP: 0.9,
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    expect(body).not.toHaveProperty('temperature');
    // info omp supports-sampling-params 整组省略语义：top_p 与 temperature 同门控
    expect(body).not.toHaveProperty('top_p');
  });

  it('常规对话模型 → temperature 与 top_p 正常透传（回归）', () => {
    const body = buildResponsesBody(
      'deepseek-chat',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        temperature: 0.7,
        topP: 0.9,
      } as unknown as LanguageModelV3CallOptions,
      false,
      'deepseek'
    );
    expect(body).toHaveProperty('temperature', 0.7);
    expect(body).toHaveProperty('top_p', 0.9);
  });

  it('strict 工具 schema 加固：根节点补 additionalProperties=false + required 全键', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        tools: [
          {
            type: 'function',
            name: 'TaskCreate',
            description: '派发子任务',
            inputSchema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                detail: { type: 'object', properties: { text: { type: 'string' } } },
              },
            },
          },
        ],
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    const tools = body.tools as Array<Record<string, unknown>>;
    const params = tools[0].parameters as Record<string, unknown>;
    expect(params).toHaveProperty('additionalProperties', false);
    expect(params).toHaveProperty('required', ['title', 'detail']);
    // info 嵌套 object 节点同样加固（strict 模式逐层校验）
    const detail = (params.properties as Record<string, unknown>).detail as Record<string, unknown>;
    expect(detail).toHaveProperty('additionalProperties', false);
    expect(detail).toHaveProperty('required', ['text']);
    expect(tools[0]).toHaveProperty('strict', true);
  });

  it('schema 内 anyOf/items 分支中的 object 节点同样加固', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        tools: [
          {
            type: 'function',
            name: 'Patch',
            description: '补丁',
            inputSchema: {
              type: 'object',
              properties: {
                payload: {
                  anyOf: [
                    { type: 'object', properties: { a: { type: 'string' } } },
                    { type: 'array', items: { type: 'object', properties: { b: { type: 'string' } } } },
                  ],
                },
              },
            },
          },
        ],
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    const tools = body.tools as Array<Record<string, unknown>>;
    const params = tools[0].parameters as Record<string, unknown>;
    const payload = (params.properties as Record<string, unknown>).payload as Record<string, unknown>;
    const branches = payload.anyOf as Array<Record<string, unknown>>;
    expect(branches[0]).toHaveProperty('additionalProperties', false);
    expect(branches[1].items).toHaveProperty('additionalProperties', false);
  });

  it('显式 additionalProperties=true 的节点 → 整工具回退非 strict，保留开放对象', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        tools: [
          {
            type: 'function',
            name: 'Open',
            description: '开放',
            inputSchema: {
              type: 'object',
              properties: { a: { type: 'string' } },
              additionalProperties: true,
            },
          },
        ],
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    const tools = body.tools as Array<Record<string, unknown>>;
    const params = tools[0].parameters as Record<string, unknown>;
    // info 自由对象无法用 strict 表达：不闭成空对象，整工具回退 strict:false
    expect(tools[0]).toHaveProperty('strict', false);
    expect(params).toHaveProperty('additionalProperties', true);
    expect(params).not.toHaveProperty('required');
  });

  it('patternProperties 自由键集合 → 整工具回退非 strict', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        tools: [
          {
            type: 'function',
            name: 'Map',
            description: '键值映射',
            inputSchema: {
              type: 'object',
              properties: {
                labels: {
                  type: 'object',
                  patternProperties: { '^[a-z]+$': { type: 'string' } },
                },
              },
            },
          },
        ],
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    const tools = body.tools as Array<Record<string, unknown>>;
    expect(tools[0]).toHaveProperty('strict', false);
    const params = tools[0].parameters as Record<string, unknown>;
    const labels = (params.properties as Record<string, unknown>).labels as Record<string, unknown>;
    expect(labels).toHaveProperty('additionalProperties', true);
    expect(labels).not.toHaveProperty('patternProperties');
  });

  it('strict 不支持的关键字（propertyNames 等）→ 递归剥离', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        tools: [
          {
            type: 'function',
            name: 'browser_control',
            description: '控制',
            inputSchema: {
              type: 'object',
              properties: {
                fingerprint: {
                  type: 'object',
                  properties: { id: { type: 'string', pattern: '^fp_' } },
                  propertyNames: { pattern: '^[a-z]+$' },
                },
                mode: { type: 'string', format: 'ipv4' },
              },
            },
          },
        ],
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    const tools = body.tools as Array<Record<string, unknown>>;
    const params = tools[0].parameters as Record<string, unknown>;
    const fingerprint = (params.properties as Record<string, unknown>).fingerprint as Record<string, unknown>;
    expect(fingerprint).not.toHaveProperty('propertyNames');
    expect(fingerprint).toHaveProperty('additionalProperties', false);
    // info 标量约束（pattern/format 等 strict 不支持）同样剥离
    const idNode = (fingerprint.properties as Record<string, unknown>).id as Record<string, unknown>;
    expect(idNode).not.toHaveProperty('pattern');
    const modeNode = (params.properties as Record<string, unknown>).mode as Record<string, unknown>;
    expect(modeNode).not.toHaveProperty('format');
    expect(modeNode).toHaveProperty('type', 'string');
  });

  it('type 数组联合（如 [string, null]）→ 规范化为首个受支持类型', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        tools: [
          {
            type: 'function',
            name: 'Set',
            description: '设置',
            inputSchema: {
              type: 'object',
              properties: {
                value: { type: ['string', 'null'] },
              },
            },
          },
        ],
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    const tools = body.tools as Array<Record<string, unknown>>;
    const params = tools[0].parameters as Record<string, unknown>;
    const valueNode = (params.properties as Record<string, unknown>).value as Record<string, unknown>;
    expect(valueNode).toHaveProperty('type', 'string');
  });

  it('无属性 object 节点 → 保持开放语义并回退非 strict（上游拒绝空对象闭合）', () => {
    const body = buildResponsesBody(
      'gpt-6-luna',
      {
        prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
        tools: [
          {
            type: 'function',
            name: 'Ping',
            description: '探活',
            inputSchema: {
              type: 'object',
              properties: {
                meta: { type: 'object' },
              },
            },
          },
        ],
      } as unknown as LanguageModelV3CallOptions,
      false,
      'openai'
    );
    const tools = body.tools as Array<Record<string, unknown>>;
    expect(tools[0]).toHaveProperty('strict', false);
    const params = tools[0].parameters as Record<string, unknown>;
    const metaNode = (params.properties as Record<string, unknown>).meta as Record<string, unknown>;
    expect(metaNode).toHaveProperty('type', 'object');
    expect(metaNode).toHaveProperty('properties', {});
    expect(metaNode).toHaveProperty('additionalProperties', true);
    expect(metaNode).not.toHaveProperty('required');
  });
});

describe('Responses 工具结果图片投影与提升', () => {
  const imageBase64 = 'A'.repeat(512);

  /** 构造带图片块工具结果的 Responses 输入 */
  function makeImagePrompt(): LanguageModelV3Prompt {
    return [
      { role: 'user', content: [{ type: 'text', text: '看图' }] },
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: 'call_img', toolName: 'view_image', input: {} }],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_img',
            toolName: 'view_image',
            output: {
              type: 'content',
              value: [
                { type: 'text', text: '截图结果' },
                { type: 'image-data', data: imageBase64, mediaType: 'image/png' },
              ],
            },
          },
        ],
      },
    ] as unknown as LanguageModelV3Prompt;
  }

  it('视觉模型：function_call_output 不含 base64，图片提升为后续 input_image 用户项', () => {
    const { input } = toResponsesInput(makeImagePrompt(), {
      capabilities: {
        contextWindow: 128_000,
        supportsTools: true,
        supportsReasoning: false,
        supportsVision: true,
      },
    });
    const output = input.find((item) => item.type === 'function_call_output') as
      | { output?: string }
      | undefined;
    expect(output?.output).toContain('[image attached in following message]');
    expect(output?.output).not.toContain(imageBase64);
    const hoisted = input.find(
      (item) =>
        item.role === 'user' &&
        Array.isArray(item.content) &&
        (item.content as Array<{ type?: string }>).some((part) => part.type === 'input_image'),
    );
    expect(hoisted).toBeDefined();
    expect(JSON.stringify(hoisted)).toContain(`data:image/png;base64,${imageBase64}`);
    expect(JSON.stringify(input).split(imageBase64).length - 1).toBe(1);
  });

  it('非视觉模型：仅保留占位文本且不提升图片', () => {
    const { input } = toResponsesInput(makeImagePrompt(), {
      capabilities: {
        contextWindow: 128_000,
        supportsTools: true,
        supportsReasoning: false,
        supportsVision: false,
      },
    });
    expect(JSON.stringify(input)).not.toContain(imageBase64);
    const output = input.find((item) => item.type === 'function_call_output') as
      | { output?: string }
      | undefined;
    expect(output?.output).toContain('[image omitted: model does not support vision]');
    expect(
      input.some(
        (item) =>
          item.role === 'user' &&
          Array.isArray(item.content) &&
          (item.content as Array<{ type?: string }>).some((part) => part.type === 'input_image'),
      ),
    ).toBe(false);
  });
});
