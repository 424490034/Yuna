/**
 * 机械丢弃（shake）单测：
 * 可恢复工具结果文本被替换为占位；最近窗口、skill/artifact 读取与结构化图片保留；
 * 救援模式可丢弃最新超大结果；收益低于门槛时不改写历史。
 */
import { describe, expect, it } from '@jest/globals';

import {
  compactHistoryForSend,
  RESCUE_SHAKE_PROTECT_TOKENS,
  SHAKE_BLOCK_PLACEHOLDER_PREFIX,
  SHAKE_PLACEHOLDER_PREFIX,
  scanShakableTextBlocks,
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

/** 构造带正文的 assistant 历史项 */
function textAssistant(text: string): { role: 'assistant'; content: string } {
  return {
    role: 'assistant',
    content: stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text, step: 1 }],
    }),
  };
}

/** 大结果正文 */
const BIG_RESULT = 'const value = 1;\n'.repeat(2000);

/** 超过块级门槛的大代码块 */
const BIG_FENCE = `\`\`\`ts\n${'const value = 1;\n'.repeat(600)}\`\`\``;

/** 低于块级门槛的小代码块 */
const SMALL_FENCE = `\`\`\`ts\n${'const value = 1;\n'.repeat(20)}\`\`\``;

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
      deterministicPrune: false,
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

  it('块级扫描只命中达到门槛的完整围栏代码块', () => {
    expect(scanShakableTextBlocks(BIG_FENCE)).toHaveLength(1);
    expect(scanShakableTextBlocks(SMALL_FENCE)).toHaveLength(0);
    expect(scanShakableTextBlocks(`\`\`\`ts\n${'x'.repeat(5000)}`)).toHaveLength(0);
  });

  it('块级扫描命中顶层 XML 块并合并嵌套区间', () => {
    const xml = `<artifact>\n${'x'.repeat(5000)}\n</artifact>`;
    expect(scanShakableTextBlocks(xml)).toHaveLength(1);
    const nested = `<outer>\n<inner>\n${'x'.repeat(5000)}\n</inner>\n</outer>`;
    expect(scanShakableTextBlocks(nested)).toHaveLength(1);
    const fencedXml = `\`\`\`xml\n<artifact>\n${'x'.repeat(5000)}\n</artifact>\n\`\`\``;
    expect(scanShakableTextBlocks(fencedXml)).toHaveLength(1);
  });

  it('assistant 正文只丢大代码块，保留叙述正文', () => {
    const item = textAssistant(`需求说明\n\n${BIG_FENCE}\n\n结束`);
    const shaped = shakeHistoryForModelSend([item], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(true);
    expect(shaped.elidedBlockCount).toBe(1);
    expect(shaped.trimmedResultCount).toBe(0);
    expect(shaped.items[0]?.content).toContain('需求说明');
    expect(shaped.items[0]?.content).toContain('结束');
    expect(shaped.items[0]?.content).toContain(SHAKE_BLOCK_PLACEHOLDER_PREFIX);
    expect(shaped.items[0]?.content).not.toContain('const value = 1;');
  });

  it('小代码块与用户消息正文保留', () => {
    const assistant = textAssistant(`说明\n\n${SMALL_FENCE}\n\n结尾`);
    const user = { role: 'user' as const, content: `请参考\n\n${SMALL_FENCE}\n\n完成` };
    const shaped = shakeHistoryForModelSend([user, assistant], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(false);
    expect(shaped.items[0]?.content).toContain('const value = 1;');
    expect(shaped.items[1]?.content).toContain('const value = 1;');
  });

  it('用户消息中的大代码块按块丢弃', () => {
    const user = { role: 'user' as const, content: `请参考\n\n${BIG_FENCE}\n\n完成` };
    const shaped = shakeHistoryForModelSend([user], {
      protectTokens: 0,
      minSavingsTokens: 0,
    });
    expect(shaped.changed).toBe(true);
    expect(shaped.elidedBlockCount).toBe(1);
    expect(shaped.items[0]?.content).toContain('请参考');
    expect(shaped.items[0]?.content).toContain('完成');
    expect(shaped.items[0]?.content).toContain(SHAKE_BLOCK_PLACEHOLDER_PREFIX);
  });
});


