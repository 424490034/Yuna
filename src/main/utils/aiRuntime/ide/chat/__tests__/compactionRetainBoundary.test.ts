/**
 * 压缩保留边界（kept 边界）守护：
 * 摘要压缩保留区的切点必须落在消息边界，同一条助手消息内的并行工具批次
 * 保持整组（调用与结果同侧），绝不把一次并行调用的调用与其结果拆开。
 */
import { describe, expect, it } from '@jest/globals';

import { compactHistoryForSend, computeRetainStart } from '../chatContextCore';
import type { CompactHistoryItem } from '../chatContextCore';
import type { AgentAssistantToolPart } from '../structuredAssistantCore';
import {
  parseAgentAssistantPayload,
  stringifyAgentAssistantPayload,
} from '../structuredAssistantCore';

/** 大结果正文（拉高 token，逼近保留边界） */
const BIG = 'const value = 1;\n'.repeat(2000);

/** 构造含一组并行工具调用的助手历史项（调用与结果在同一条消息内） */
function parallelBatch(ids: string[]): CompactHistoryItem {
  return {
    role: 'assistant',
    content: stringifyAgentAssistantPayload({
      _asyncAssistant: 1,
      v: 1,
      parts: ids.map((id) => ({
        type: 'tool' as const,
        toolUseId: id,
        name: 'read',
        args: { path: `${id}.ts` },
        result: BIG,
        success: true,
      })),
    }),
  };
}

/** 从助手历史项中取出工具调用块 */
function toolParts(content: string): AgentAssistantToolPart[] {
  const payload = parseAgentAssistantPayload(content);
  if (!payload) {
    return [];
  }
  return payload.parts.filter((part): part is AgentAssistantToolPart => part.type === 'tool');
}

describe('compaction 保留边界不切断并行工具批次', () => {
  it('保留起点前移到 user 边界，其前的并行批次整组进入摘要', () => {
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 'start' },
      parallelBatch(['call-1', 'call-2']),
      { role: 'user', content: 'mid' },
      parallelBatch(['call-3', 'call-4']),
      { role: 'user', content: 'tail' },
    ];
    const start = computeRetainStart(history, 2, 100);
    // info 尾部第 2 条起算后前移到最近的 user：保留区从尾部 user 开始
    expect(start).toBe(4);
    expect(history[start].role).toBe('user');
    // info 两个并行批次都在保留区之前整组进入摘要（不落在批次中间）
    expect(3).toBeLessThan(start);
    expect(1).toBeLessThan(start);
  });

  it('无后续 user 边界时保留起点落在原子助手项，批次内调用与结果成对', () => {
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 's'.repeat(4000) },
      parallelBatch(['call-1', 'call-2']),
      parallelBatch(['call-3', 'call-4']),
    ];
    const start = computeRetainStart(history, 2, 100);
    // info 其后没有 user 可前移，回退到 token 起点（整条助手消息）
    expect(start).toBe(2);
    const parts = toolParts(history[start].content);
    expect(parts.map((part) => part.toolUseId)).toEqual(['call-3', 'call-4']);
    parts.forEach((part) => expect(part.result.length).toBeGreaterThan(0));
  });

  it('summary 压缩后保留尾部任一工具调用都带结果（批次不被切半）', () => {
    const history: CompactHistoryItem[] = [
      { role: 'user', content: 'init '.repeat(3000) },
      parallelBatch(['call-1', 'call-2']),
      { role: 'user', content: 'next '.repeat(3000) },
      parallelBatch(['call-3', 'call-4']),
    ];
    const result = compactHistoryForSend(history, {
      tokenLimit: 120,
      recentKeep: 2,
      summaryText: '此前对话摘要',
      force: true,
    });
    expect(result.level).toBe('summary');
    expect(result.retainedFrom).toBeGreaterThan(0);
    // info 首条为摘要投影
    expect(result.items[0]?.role).toBe('user');
    // info 保留尾部每个工具调用都有非空结果：没有孤立 tool_use
    for (const item of result.items.slice(1)) {
      if (item.role !== 'assistant') {
        continue;
      }
      for (const part of toolParts(item.content)) {
        expect(part.toolUseId.length).toBeGreaterThan(0);
        expect(part.result.length).toBeGreaterThan(0);
      }
    }
  });
});
