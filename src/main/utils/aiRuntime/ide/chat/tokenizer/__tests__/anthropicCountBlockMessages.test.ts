/**
 * 官方计数请求块结构构造单测
 *
 * 覆盖结构化助手载荷的块展开、tool_use/tool_result 配对、
 * 角色交替合并与回退原因产出。全部为纯函数校验，不触网。
 */
import {
  buildBlockCountMessages,
  type CountBlockHistoryItem,
} from '../anthropicCountBlockMessages';
import { filterCountableMessages } from '../anthropicCountTokensCore';
import type { AnthropicCountMessage } from '../anthropicCountTokensRequest';

/** 构造结构化助手载荷文本 */
function assistantPayload(
  parts: Record<string, unknown>[],
  reasoning?: Record<string, unknown>[],
): string {
  return JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts,
    ...(reasoning ? { reasoning } : {}),
  });
}

/** 构造工具轨迹块 */
function toolPart(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    type: 'tool',
    toolUseId: 'toolu_1',
    name: 'read_file',
    args: { path: 'a.ts' },
    result: '文件内容',
    success: true,
    step: 0,
    ...overrides,
  };
}

describe('buildBlockCountMessages · 块结构展开', () => {
  it('结构化助手载荷展开为 tool_use/tool_result 块并保持配对', () => {
    const history: CountBlockHistoryItem[] = [
      { role: 'user', content: '帮我看下这个文件' },
      {
        role: 'assistant',
        content: assistantPayload([
          { type: 'text', text: '正在读取', step: 0 },
          toolPart({ toolUseId: 'toolu_a1' }),
        ]),
      },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.messages).toEqual([
      { role: 'user', content: '帮我看下这个文件' },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '正在读取' },
          { type: 'tool_use', id: 'toolu_a1', name: 'read_file', input: { path: 'a.ts' } },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_a1', content: '文件内容' }],
      },
    ]);
  });

  it('工具结果与后续用户文本合并为同一条 user 消息（tool_result 在前）', () => {
    const history: CountBlockHistoryItem[] = [
      { role: 'user', content: '查一下' },
      { role: 'assistant', content: assistantPayload([toolPart({ toolUseId: 'toolu_b1' })]) },
      { role: 'user', content: '继续下一步' },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.messages).toHaveLength(3);
    const merged = result.messages[2];
    expect(merged.role).toBe('user');
    expect(merged.content).toEqual([
      { type: 'tool_result', tool_use_id: 'toolu_b1', content: '文件内容' },
      { type: 'text', text: '继续下一步' },
    ]);
  });

  it('相邻 assistant 消息合并保持角色交替', () => {
    const history: CountBlockHistoryItem[] = [
      {
        role: 'assistant',
        content: assistantPayload([{ type: 'text', text: '第一段', step: 0 }]),
      },
      {
        role: 'assistant',
        content: assistantPayload([{ type: 'text', text: '第二段', step: 1 }]),
      },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.messages).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '第一段' },
          { type: 'text', text: '第二段' },
        ],
      },
    ]);
  });

  it('纯文本历史保持字符串 content 且不产生回退原因', () => {
    const history: CountBlockHistoryItem[] = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '有什么可以帮你' },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.messages).toEqual([
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '有什么可以帮你' },
    ]);
  });

  it('user 消息优先采用 modelContent 快照', () => {
    const history: CountBlockHistoryItem[] = [
      { role: 'user', content: '落库原文', modelContent: '模型实际看到的展开内容' },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.messages).toEqual([
      { role: 'user', content: '模型实际看到的展开内容' },
    ]);
  });
});

describe('buildBlockCountMessages · 思考与异常形态', () => {
  it('带 signature 的 reasoning 转 thinking 块', () => {
    const history: CountBlockHistoryItem[] = [
      {
        role: 'assistant',
        content: assistantPayload(
          [{ type: 'text', text: '结论', step: 0 }],
          [{ text: '思考过程', signature: 'sig-1', step: 0 }],
        ),
      },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.messages).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '思考过程', signature: 'sig-1' },
          { type: 'text', text: '结论' },
        ],
      },
    ]);
  });

  it('redactedData 的 reasoning 转 redacted_thinking 块', () => {
    const history: CountBlockHistoryItem[] = [
      {
        role: 'assistant',
        content: assistantPayload(
          [{ type: 'text', text: '结论', step: 0 }],
          [{ text: '', redactedData: 'opaque-blob', step: 0 }],
        ),
      },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.messages).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'redacted_thinking', data: 'opaque-blob' },
          { type: 'text', text: '结论' },
        ],
      },
    ]);
  });

  it('失败工具结果带 is_error 标记', () => {
    const history: CountBlockHistoryItem[] = [
      {
        role: 'assistant',
        content: assistantPayload([
          toolPart({ toolUseId: 'toolu_c1', success: false, result: '命令执行失败' }),
        ]),
      },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.messages).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'toolu_c1', name: 'read_file', input: { path: 'a.ts' } },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_c1', content: '命令执行失败', is_error: true }],
      },
    ]);
  });

  it('畸形助手载荷整条按纯文本回放且不产生回退原因', () => {
    const history: CountBlockHistoryItem[] = [
      { role: 'assistant', content: '{"_asyncAssistant":1,截断的坏数据' },
    ];
    const result = buildBlockCountMessages(history);
    expect(result.fallbackReason).toBeUndefined();
    expect(result.messages).toEqual([
      { role: 'assistant', content: '{"_asyncAssistant":1,截断的坏数据' },
    ]);
  });

  it('空历史返回回退原因且不产出消息', () => {
    const result = buildBlockCountMessages([]);
    expect(result.messages).toHaveLength(0);
    expect(result.fallbackReason).toBeDefined();
  });
});

describe('buildBlockCountMessages · 与过滤层协同', () => {
  it('块结构消息通过不受支持块过滤后保留工具块', () => {
    const history: CountBlockHistoryItem[] = [
      { role: 'user', content: '查一下' },
      { role: 'assistant', content: assistantPayload([toolPart({ toolUseId: 'toolu_d1' })]) },
    ];
    const result = buildBlockCountMessages(history);
    const filtered = filterCountableMessages(result.messages as AnthropicCountMessage[]);
    expect(filtered).toHaveLength(3);
    const assistantBlocks = filtered[1].content as Array<{ type: string }>;
    const userBlocks = filtered[2].content as Array<{ type: string }>;
    expect(assistantBlocks.some((b) => b.type === 'tool_use')).toBe(true);
    expect(userBlocks.some((b) => b.type === 'tool_result')).toBe(true);
  });
});
