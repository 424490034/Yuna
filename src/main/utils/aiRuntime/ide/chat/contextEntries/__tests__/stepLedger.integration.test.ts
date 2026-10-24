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
});
