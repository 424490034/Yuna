/**
 * @jest-environment node
 */
// info recoveredStreamDedupCore 单元测试 — 流断恢复去重（文本/工具调用/finish usage）

import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import {
  createRecoveredStreamProgress,
  dedupeRecoveredStreamParts,
  recordEmittedStreamPart,
} from '../recoveredStreamDedupCore';

/** 记录已下发的流事件 */
function progressOf(parts: LanguageModelV3StreamPart[]) {
  const progress = createRecoveredStreamProgress();
  for (const part of parts) {
    recordEmittedStreamPart(progress, part);
  }
  return progress;
}

/** 汇总文本增量 */
function textOf(parts: LanguageModelV3StreamPart[]): string {
  return parts
    .filter((part) => part.type === 'text-delta')
    .map((part) => (part as { delta: string }).delta)
    .join('');
}

describe('dedupeRecoveredStreamParts', () => {
  it('已流出部分文本：恢复只补发后缀且沿用原文本块 id', () => {
    const progress = progressOf([
      { type: 'text-start', id: 'text-0' },
      { type: 'text-delta', id: 'text-0', delta: 'hello' },
    ]);
    const recovered: LanguageModelV3StreamPart[] = [
      { type: 'text-start', id: 'recovered' },
      { type: 'text-delta', id: 'recovered', delta: 'hello world' },
      { type: 'text-end', id: 'recovered' },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'completed' },
        usage: { inputTokens: { total: 1 }, outputTokens: { total: 2 } },
      } as LanguageModelV3StreamPart,
    ];

    const deduped = dedupeRecoveredStreamParts(progress, recovered);

    expect(textOf(deduped)).toBe(' world');
    expect(deduped.filter((part) => part.type === 'text-start')).toHaveLength(0);
    expect(deduped.filter((part) => part.type === 'text-end')).toEqual([
      { type: 'text-end', id: 'text-0' },
    ]);
    expect(deduped.filter((part) => part.type === 'finish')).toHaveLength(1);
  });

  it('文本已完整流出：恢复不重复任何文本', () => {
    const progress = progressOf([
      { type: 'text-start', id: 'text-0' },
      { type: 'text-delta', id: 'text-0', delta: 'hello world' },
      { type: 'text-end', id: 'text-0' },
    ]);
    const deduped = dedupeRecoveredStreamParts(progress, [
      { type: 'text-start', id: 'recovered' },
      { type: 'text-delta', id: 'recovered', delta: 'hello world' },
      { type: 'text-end', id: 'recovered' },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'completed' },
      } as LanguageModelV3StreamPart,
    ]);

    expect(textOf(deduped)).toBe('');
    expect(deduped.map((part) => part.type)).toEqual(['finish']);
  });

  it('finish 已发出：恢复不再注入第二个 finish（usage 只记一次）', () => {
    const progress = progressOf([
      { type: 'text-delta', id: 'text-0', delta: 'done' },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'completed' },
        usage: { inputTokens: { total: 3 }, outputTokens: { total: 4 } },
      } as LanguageModelV3StreamPart,
    ]);
    const deduped = dedupeRecoveredStreamParts(progress, [
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'completed' },
        usage: { inputTokens: { total: 3 }, outputTokens: { total: 4 } },
      } as LanguageModelV3StreamPart,
    ]);

    expect(deduped).toHaveLength(0);
  });

  it('已下发的工具调用不重复', () => {
    const progress = progressOf([
      { type: 'tool-input-start', id: 'call_1', toolName: 'search' },
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'search', input: '{}' },
    ]);
    const deduped = dedupeRecoveredStreamParts(progress, [
      { type: 'tool-input-start', id: 'call_1', toolName: 'search' },
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'search', input: '{}' },
      { type: 'tool-call', toolCallId: 'call_2', toolName: 'read', input: '{}' },
    ]);

    expect(deduped).toEqual([
      { type: 'tool-call', toolCallId: 'call_2', toolName: 'read', input: '{}' },
    ]);
  });

  it('无任何已发增量：恢复事件原样保留', () => {
    const progress = createRecoveredStreamProgress();
    const recovered: LanguageModelV3StreamPart[] = [
      { type: 'text-start', id: 'recovered' },
      { type: 'text-delta', id: 'recovered', delta: 'full' },
      { type: 'text-end', id: 'recovered' },
      {
        type: 'finish',
        finishReason: { unified: 'stop', raw: 'completed' },
      } as LanguageModelV3StreamPart,
    ];

    expect(dedupeRecoveredStreamParts(progress, recovered)).toEqual(recovered);
  });
});
