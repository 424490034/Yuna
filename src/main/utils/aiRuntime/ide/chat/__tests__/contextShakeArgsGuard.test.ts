/**
 * shake（机械丢弃）参数守护：
 * 丢弃工具结果正文、文本代码块时，工具调用的 args 必须逐字节原样保留，
 * 结果占位文本绝不写回 args（否则模型会照抄占位当参数）。
 */
import { describe, expect, it } from '@jest/globals';

import {
  SHAKE_BLOCK_PLACEHOLDER_PREFIX,
  SHAKE_PLACEHOLDER_PREFIX,
  shakeHistoryForModelSend,
} from '../chatContextCore';
import type {
  AgentAssistantToolPart,
  AgentToolResultContent,
} from '../structuredAssistantCore';
import {
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
} from '../structuredAssistantCore';

/** 大结果正文 */
const BIG_RESULT = 'const value = 1;\n'.repeat(2000);

/** 超过块级门槛的大代码块 */
const BIG_FENCE = `\`\`\`ts\n${'const value = 1;\n'.repeat(600)}\`\`\``;

/** 构造带单个工具结果的 assistant 历史项 */
function toolAssistant(input: {
  result: string;
  tool?: string;
  args?: Record<string, unknown>;
  resultStructured?: AgentToolResultContent;
}): { role: 'assistant'; content: string } {
  return {
    role: 'assistant',
    content: stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        {
          type: 'tool',
          toolUseId: 'tool-1',
          name: input.tool ?? 'read',
          args: input.args ?? { path: 'src/a.ts' },
          result: input.result,
          success: true,
          ...(input.resultStructured !== undefined
            ? { resultStructured: input.resultStructured }
            : {}),
        },
      ],
    }),
  };
}

/** 构造含多个并行工具调用的 assistant 历史项 */
function batchAssistant(
  tools: Array<{ id: string; args: Record<string, unknown>; result: string }>,
): { role: 'assistant'; content: string } {
  return {
    role: 'assistant',
    content: stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: tools.map((tool) => ({
        type: 'tool' as const,
        toolUseId: tool.id,
        name: 'read',
        args: tool.args,
        result: tool.result,
        success: true,
      })),
    }),
  };
}

/** 从 assistant 历史项中取出全部工具调用块 */
function readToolParts(content: string): AgentAssistantToolPart[] {
  const payload = parseAgentAssistantPayload(content);
  if (!payload) {
    return [];
  }
  return payload.parts.filter((part): part is AgentAssistantToolPart => part.type === 'tool');
}

describe('shake 不重写工具调用参数（守护）', () => {
  it('工具结果被占位后 args 逐字节不变，且不含任何占位标记', () => {
    const args = {
      path: 'src/a.ts',
      content: 'const value = 1;\n'.repeat(50),
      nested: { flags: ['x', 'y'], count: 2 },
    };
    const item = toolAssistant({ result: BIG_RESULT, args });
    const shaped = shakeHistoryForModelSend([item], { protectTokens: 0, minSavingsTokens: 0 });
    expect(shaped.changed).toBe(true);
    const [tool] = readToolParts(shaped.items[0]!.content);
    expect(tool).toBeDefined();
    // info 结果正文被替换为占位，参数保持原样
    expect(tool!.result).toContain(SHAKE_PLACEHOLDER_PREFIX);
    expect(tool!.args).toEqual(args);
    expect(JSON.stringify(tool!.args)).toBe(JSON.stringify(args));
    // info 参数中不得混入结果/块占位前缀或旧式占位标记
    expect(JSON.stringify(tool!.args)).not.toContain(SHAKE_PLACEHOLDER_PREFIX);
    expect(JSON.stringify(tool!.args)).not.toContain(SHAKE_BLOCK_PLACEHOLDER_PREFIX);
    expect(JSON.stringify(tool!.args)).not.toContain('[shaken ~');
    // info 调用标识与工具名不变
    expect(tool!.toolUseId).toBe('tool-1');
    expect(tool!.name).toBe('read');
  });

  it('并行工具批次：每个调用的 args 均原样保留，仅结果被占位', () => {
    const sources = [
      { id: 'call-1', args: { path: 'src/a.ts', limit: 10 }, result: BIG_RESULT },
      { id: 'call-2', args: { path: 'src/b.ts', limit: 20 }, result: BIG_RESULT },
      { id: 'call-3', args: { path: 'src/c.ts', limit: 30 }, result: BIG_RESULT },
    ];
    const item = batchAssistant(sources);
    const shaped = shakeHistoryForModelSend([item], { protectTokens: 0, minSavingsTokens: 0 });
    expect(shaped.changed).toBe(true);
    const parts = readToolParts(shaped.items[0]!.content);
    expect(parts).toHaveLength(sources.length);
    parts.forEach((part, index) => {
      const source = sources[index];
      expect(part.toolUseId).toBe(source.id);
      expect(part.args).toEqual(source.args);
      expect(JSON.stringify(part.args)).toBe(JSON.stringify(source.args));
      expect(JSON.stringify(part.args)).not.toContain(SHAKE_PLACEHOLDER_PREFIX);
      expect(part.result).toContain(SHAKE_PLACEHOLDER_PREFIX);
    });
  });

  it('文本块级丢弃不改写同一消息内工具调用参数', () => {
    const args = { path: 'src/mixed.ts', marker: 'keep-args-bytes' };
    const content = stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: `说明\n\n${BIG_FENCE}\n\n结尾`, step: 1 },
        { type: 'tool', toolUseId: 'call-mixed', name: 'read', args, result: BIG_RESULT, success: true },
      ],
    });
    const shaped = shakeHistoryForModelSend([{ role: 'assistant', content }], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(true);
    const parts = parseAgentAssistantPayload(shaped.items[0]!.content)?.parts ?? [];
    const tool = parts.find((part): part is AgentAssistantToolPart => part.type === 'tool');
    expect(tool).toBeDefined();
    expect(tool!.args).toEqual(args);
    expect(JSON.stringify(tool!.args)).toBe(JSON.stringify(args));
    const textPart = parts.find((part) => part.type === 'text');
    expect(textPart && textPart.type === 'text' ? textPart.text : '').toContain(
      SHAKE_BLOCK_PLACEHOLDER_PREFIX,
    );
  });

  it('旧版 XML 工具结果替换不产生旧式占位标记', () => {
    const content = `<tool_result tool="read" success="true">${BIG_RESULT}</tool_result>\n`;
    const shaped = shakeHistoryForModelSend([{ role: 'assistant', content }], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(true);
    expect(shaped.items[0]?.content).not.toContain('[shaken ~');
    expect(shaped.items[0]?.content).toContain(SHAKE_PLACEHOLDER_PREFIX);
  });
});
