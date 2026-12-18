/**
 * step 账本集成测试（W1.2）
 *
 * 用真实 `streamText` 工具循环 + 假语言模型验证：
 * 第二步请求包含第一步的完整工具历史；账本只读派生不丢工具配对。
 */
import { stepCountIs, streamText, tool } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';
import type { ModelMessage } from 'ai';
import { z } from 'zod';
import { initEntryLedger } from '../sendPathWiring';
import { appendStepMessages, appendSteerEntry } from '../stepLedger';
import type { ContextEntry } from '../types';
import { deriveStepMessages } from '../sendPathWiring';

/** 步级用量（v3 结构） */
const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** 第一 steps 流分片：发起一次工具调用 */
function toolCallChunks(): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: '{"query":"x"}' },
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_calls' }, usage: USAGE },
  ];
}

/** 第二步流分片：输出文本收尾 */
function textChunks(): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: '完成' },
    { type: 'text-end', id: 't1' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: USAGE },
  ];
}

describe('step 账本集成', () => {
  it('两 step + 一次工具调用：第二步请求包含完整工具历史', async () => {
    const calls: LanguageModelV3CallOptions[] = [];
    const model = new MockLanguageModelV3({
      doStream: async (options) => {
        calls.push(options);
        const chunks = calls.length === 1 ? toolCallChunks() : textChunks();
        return {
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              for (const chunk of chunks) {
                controller.enqueue(chunk);
              }
              controller.close();
            },
          }),
        };
      },
    });

    let ledger: ContextEntry[] = initEntryLedger([{ role: 'user', content: '查询' }], 1000);
    const result = streamText({
      model,
      system: '你是助手',
      tools: {
        lookup: tool({
          description: '查询',
          inputSchema: z.object({ query: z.string() }),
          execute: async ({ query }) => ({ echo: query }),
        }),
      },
      stopWhen: stepCountIs(3),
      messages: [{ role: 'user', content: '查询' }],
      prepareStep: ({ messages }) => ({
        messages: deriveStepMessages({ mode: 'entry', entries: ledger, legacyMessages: messages }),
      }),
      onStepFinish: (step) => {
        ledger = appendStepMessages(ledger, step.response.messages, 2000);
      },
    });
    await result.text;

    expect(calls).toHaveLength(2);
    const secondPrompt = calls[1].prompt;
    const assistant = secondPrompt.find((message) => message.role === 'assistant');
    const assistantParts = Array.isArray(assistant?.content) ? assistant.content : [];
    expect(assistantParts.some((part) => part.type === 'tool-call')).toBe(true);
    const toolMessage = secondPrompt.find((message) => message.role === 'tool');
    expect(toolMessage).toBeDefined();
    expect(toolMessage?.content).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'tool-result', toolCallId: 'call-1' })]),
    );

    const messageEntries = ledger.filter((entry) => entry.kind === 'message');
    // info 基线 1 条 + 第一步（工具调用/结果）2 条 + 第二步文本 1 条，且无重复前缀
    expect(messageEntries).toHaveLength(4);
    expect(messageEntries.filter((entry) => entry.role === 'assistant')).toHaveLength(2);
  });

  it('重复追加同一步响应不膨胀账本', () => {
    let ledger = initEntryLedger([{ role: 'user', content: '查询' }], 1000);
    const stepMessages: ModelMessage[] = [
      {
        role: 'assistant',
        content: [{ type: 'tool-call', toolCallId: 'call-1', toolName: 'lookup', input: { query: 'x' } }],
      },
    ];
    ledger = appendStepMessages(ledger, stepMessages, 2000);
    const firstSize = ledger.length;
    ledger = appendStepMessages(ledger, stepMessages, 3000);
    expect(ledger).toHaveLength(firstSize);
  });

  it('插入 steer 记录后仍按消息序列跳过历史前缀', () => {
    let ledger = initEntryLedger(
      [
        { role: 'user', content: '查询' },
        { role: 'assistant', content: '已有回答' },
      ],
      1000,
    );
    ledger = appendSteerEntry(ledger, '纠偏指令', 1500);
    ledger = appendStepMessages(
      ledger,
      [
        { role: 'user', content: '查询' },
        { role: 'assistant', content: '已有回答' },
        { role: 'assistant', content: '新增回答' },
      ],
      2000,
    );
    const messages = ledger.filter((entry) => entry.kind === 'message');
    expect(messages).toHaveLength(3);
    expect(messages[messages.length - 1]).toEqual(
      expect.objectContaining({ role: 'assistant', content: '新增回答' }),
    );
  });

  it('累计响应中的历史工具结果文本差异不重复追加工具调用', () => {
    const step1: ModelMessage[] = [
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 'call-9', toolName: 'edit', input: { path: 'a.ts' } },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-9',
            toolName: 'edit',
            output: { type: 'text', value: '已更新' },
          },
        ],
      },
    ];
    let ledger = initEntryLedger([{ role: 'user', content: '修改文件' }], 1000);
    ledger = appendStepMessages(ledger, step1, 2000);
    ledger = appendStepMessages(
      ledger,
      [
        // info SDK 累计响应保留未剥离展示尾注的旧工具结果
        {
          role: 'assistant',
          content: [
            { type: 'tool-call', toolCallId: 'call-9', toolName: 'edit', input: { path: 'a.ts' } },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-9',
              toolName: 'edit',
              output: { type: 'text', value: '已更新\n历史渲染尾注' },
            },
          ],
        },
        { role: 'assistant', content: '已修改完成' },
      ],
      3000,
    );

    const messageEntries = ledger.filter((entry) => entry.kind === 'message');
    expect(messageEntries).toHaveLength(4);
    const toolCalls = messageEntries.flatMap((entry) =>
      entry.kind === 'message' && entry.blocks
        ? entry.blocks.flatMap((block) =>
            block.type === 'tool-call' ? [block.toolCallId] : [],
          )
        : [],
    );
    expect(toolCalls).toEqual(['call-9']);
  });

  it('工具结果 output 字符串与文本包装视为同一块语义', () => {
    let ledger = initEntryLedger([{ role: 'user', content: '执行' }], 1000);
    const step: ModelMessage[] = [
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-3',
            toolName: 'lookup',
            output: '结果正文',
          },
        ],
      },
    ] as unknown as ModelMessage[];
    ledger = appendStepMessages(ledger, step, 2000);
    ledger = appendStepMessages(
      ledger,
      [
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-3',
              toolName: 'lookup',
              output: { type: 'text', value: '结果正文' },
            },
          ],
        },
      ],
      3000,
    );

    expect(ledger.filter((entry) => entry.kind === 'message')).toHaveLength(2);
  });

  it('并行工具结果入账前按调用序归一，与发送视图核验一致', () => {
    const assistantCall = {
      role: 'assistant' as const,
      content: [
        { type: 'tool-call' as const, toolCallId: 'call-a', toolName: 'lookup', input: {} },
        { type: 'tool-call' as const, toolCallId: 'call-b', toolName: 'lookup', input: {} },
      ],
    } as unknown as ModelMessage;
    const makeResult = (toolCallId: string, value: string) => ({
      type: 'tool-result' as const,
      toolCallId,
      toolName: 'lookup',
      output: { type: 'text' as const, value },
    });
    // info SDK 按完成序回填：call-b 先完成，入账必须归一为调用序（call-a 在首）
    const toolCompletionOrder = {
      role: 'tool' as const,
      content: [makeResult('call-b', 'B'), makeResult('call-a', 'A')],
    } as unknown as ModelMessage;
    let ledger = initEntryLedger([{ role: 'user', content: '查询' }], 1000);
    ledger = appendStepMessages(ledger, [assistantCall, toolCompletionOrder], 2000);
    const toolEntry = ledger.find(
      (entry) => entry.kind === 'message' && entry.role === 'tool',
    );
    expect(toolEntry?.kind).toBe('message');
    const ids =
      toolEntry?.kind === 'message'
        ? (toolEntry.blocks ?? []).flatMap((block) =>
            block.type === 'tool-result' ? [block.toolCallId] : [],
          )
        : [];
    expect(ids).toEqual(['call-a', 'call-b']);
  });
});
