/**
 * 机械丢弃（shake）单测：
 * 可恢复工具结果文本被替换为占位；最近窗口、skill/artifact 读取与结构化图片保留；
 * 救援模式可丢弃最新超大结果；收益低于门槛时不改写历史。
 */
import { describe, expect, it } from '@jest/globals';

import {
  compactHistoryForSend,
  RESCUE_SHAKE_PROTECT_TOKENS,
  SHAKE_PLACEHOLDER_PREFIX,
  shakeHistoryForModelSend,
} from '../chatContextCore';
import type { CompactHistoryItem } from '../chatContextCore';
import type { AgentToolResultContent } from '../structuredAssistantCore';
import { stringifyAgentAssistantPayload } from '../structuredAssistantCore';

/** 构造带工具结果的 assistant 历史项 */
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

/** 大结果正文 */
const BIG_RESULT = 'const value = 1;\n'.repeat(2000);

describe('shakeHistoryForModelSend', () => {
  it('丢弃旧工具结果文本并保留最近窗口', () => {
    const oldItem = toolAssistant({ result: BIG_RESULT });
    const recentItem = toolAssistant({
      result: BIG_RESULT,
      args: { path: 'src/recent.ts' },
    });
    const shaped = shakeHistoryForModelSend([oldItem, recentItem], {
      protectTokens: 10,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(true);
    expect(shaped.items).toHaveLength(2);
    expect(shaped.items[0]?.content).toContain(SHAKE_PLACEHOLDER_PREFIX);
    expect(shaped.items[1]?.content).toBe(recentItem.content);
    expect(shaped.freedTokens).toBeGreaterThan(0);
  });

  it('救援模式保护窗口为 0，可丢弃最新超大结果', () => {
    const item = toolAssistant({ result: BIG_RESULT });
    const shaped = shakeHistoryForModelSend([item], {
      protectTokens: RESCUE_SHAKE_PROTECT_TOKENS,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(true);
    expect(shaped.items[0]?.content).toContain(SHAKE_PLACEHOLDER_PREFIX);
  });

  it('skill:// 读取结果受保护', () => {
    const item = toolAssistant({
      result: BIG_RESULT,
      args: { path: 'skill://demo' },
    });
    const shaped = shakeHistoryForModelSend([item], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(false);
    expect(shaped.items[0]?.content).toBe(item.content);
  });

  it('结构化图片结果受保护', () => {
    const item = toolAssistant({
      result: BIG_RESULT,
      resultStructured: [
        { type: 'text', text: 'image loaded' },
        { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'AAA' } },
      ],
    });
    const shaped = shakeHistoryForModelSend([item], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(false);
  });

  it('收益低于门槛时保持原引用', () => {
    const item = toolAssistant({ result: 'small result' });
    const shaped = shakeHistoryForModelSend([item], {
      protectTokens: 0,
      minSavingsTokens: 1000,
    });
    expect(shaped.changed).toBe(false);
    expect(shaped.items[0]).toBe(item);
  });

  it('摘要缺失且预算裁剪不足时走救援 shake，不直接丢条 fallback', () => {
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 'start' },
      { role: 'assistant', content: 'ack' },
      { role: 'user', content: 'work' },
      { role: 'assistant', content: 'done' },
      { role: 'user', content: 'finish' },
      toolAssistant({ result: BIG_RESULT, args: { path: 'src/tail.ts' } }),
    ];
    const result = compactHistoryForSend(history, {
      tokenLimit: 2000,
      recentKeep: 2,
      summaryText: null,
    });
    expect(result.level).toBe('budget');
    expect(result.items).toHaveLength(history.length);
    expect(result.items.at(-1)?.content).toContain(SHAKE_PLACEHOLDER_PREFIX);
    expect(result.items.some((item) => item.content.includes('[CONTEXT COMPACTION]'))).toBe(false);
  });

  it('兼容旧版 XML 工具结果标签', () => {
    const content = `<tool_result tool="read" success="true">${BIG_RESULT}</tool_result>\n`;
    const shaped = shakeHistoryForModelSend([{ role: 'assistant', content }], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(true);
    expect(shaped.items[0]?.content).toContain(SHAKE_PLACEHOLDER_PREFIX);
    expect(shaped.items[0]?.content).toContain('<tool_result tool="read" success="true">');
  });
});


