/**
 * 内联工具协议与 AI SDK 工具循环集成测试。
 *
 * 验证文本协议块经流转换后由 SDK 执行工具并继续下一步。
 */

import { stepCountIs, streamText, tool } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { z } from 'zod';
import { wrapModelWithInlineTools } from '../streamTransformCore';
import type { DialectId } from '../types';

/** 用量结构 */
const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/**
 * 构造一步文本流
 *
 * @param text 输出文本
 * @returns 流片段
 */
function textPart(text: string): LanguageModelV3StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: text },
    { type: 'text-end', id: 't1' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: USAGE },
  ];
}

/** 各方言的一次工具调用文本 */
const DIALECT_CALLS: ReadonlyArray<readonly [DialectId, string]> = [
  ['yuan', '准备<tool_call name="echo">{"x":1}</tool_call>完成'],
  [
    'minimax',
    '准备<minimax:tool_call><invoke name="echo"><parameter name="x">1</parameter></invoke></minimax:tool_call>完成',
  ],
  [
    'harmony',
    '准备<|start|>assistant<|channel|>commentary to=functions.echo<|message|>{"x":1}<|call|>完成',
  ],
  ['gemini', '准备\n```tool_code\ndefault_api.echo(x=1)\n```\n完成'],
];

describe('内联工具协议 → 原生工具循环', () => {
  it.each(DIALECT_CALLS)('%s 文本调用被转换为工具执行并继续下一步', async (dialectId, callText) => {
    const executed: unknown[] = [];
    const responses: LanguageModelV3StreamPart[][] = [
      textPart(callText),
      textPart('最终结论'),
    ];
    let callIndex = 0;
    const model = new MockLanguageModelV3({
      doStream: async () => {
        const parts = responses[callIndex] ?? responses[responses.length - 1];
        callIndex += 1;
        return {
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            start(controller) {
              for (const part of parts) {
                controller.enqueue(part);
              }
              controller.close();
            },
          }),
        };
      },
    });

    const wrappedModel = wrapModelWithInlineTools(model, {
      dialectId,
      toolNames: new Set(['echo']),
    });
    const result = streamText({
      model: wrappedModel,
      prompt: 'ping',
      tools: {
        echo: tool({
          description: 'echo input',
          inputSchema: z.object({ x: z.number() }),
          execute: async (input: { x: number }) => {
            executed.push(input);
            return `echo:${input.x}`;
          },
        }),
      },
      stopWhen: stepCountIs(4),
    });

    const textParts: string[] = [];
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        textParts.push(part.text);
      }
    }

    expect(executed).toEqual([{ x: 1 }]);
    expect(textParts.join('')).toContain('最终结论');
    expect(model.doStreamCalls.length).toBe(2);
  }, 20_000);
});
