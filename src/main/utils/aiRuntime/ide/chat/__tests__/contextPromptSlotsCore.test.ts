/**
 * 提示来源片段槽位区间测试（精确区间 / 去重 / 重叠 / 预算收缩 / 与实发一致）
 */
import {
  resolvePromptSourceSlots,
  type ContextPromptSlotResolution,
} from '../contextPromptSlotsCore';
import type {
  ContextPromptSegment,
  ContextPromptSource,
} from '../contextReportCore';

/** 构造项目段（含规则文件与技能索引片段） */
function projectSegments(): ContextPromptSegment[] {
  return [
    { id: 'static', label: 'static', text: 'BASE POLICY', tokens: 12, section: 'system-prompt' },
    {
      id: 'project',
      label: 'project',
      text: '--- AGENTS.md ---\nFollow rules\n\n- reviewer: Reviews code',
      tokens: 40,
      section: 'system-prompt',
    },
    { id: 'dynamic', label: 'dynamic', text: 'dynamic tail', tokens: 8, section: 'dynamic' },
  ];
}

/** 构造规则文件来源 */
function agentsSource(overrides: Partial<ContextPromptSource> = {}): ContextPromptSource {
  return {
    id: 'file-1',
    category: 'instruction-files',
    label: 'AGENTS.md',
    path: 'AGENTS.md',
    segmentId: 'project',
    fragment: '--- AGENTS.md ---\nFollow rules',
    tokens: 20,
    ...overrides,
  };
}

/** 构造技能索引来源 */
function skillSource(overrides: Partial<ContextPromptSource> = {}): ContextPromptSource {
  return {
    id: 'skill-1',
    category: 'skills',
    label: 'reviewer',
    segmentId: 'project',
    fragment: '- reviewer: Reviews code',
    tokens: 10,
    ...overrides,
  };
}

/** 在实发段文本上校验槽位区间端点 */
function assertRangesMatchEmission(
  segments: readonly ContextPromptSegment[],
  resolution: ContextPromptSlotResolution,
): void {
  for (const slot of resolution.slots) {
    const segment = segments[slot.segmentIndex];
    expect(segment.id).toBe(slot.segmentId);
    expect(segment.text.slice(slot.start, slot.end)).toBe(slot.source.fragment);
  }
}

describe('resolvePromptSourceSlots', () => {
  it('片段归因到精确槽位区间且与实发段字节一致', () => {
    const segments = projectSegments();
    const resolution = resolvePromptSourceSlots(segments, [agentsSource(), skillSource()]);

    expect(resolution.unattributedCount).toBe(0);
    expect(resolution.slots).toHaveLength(2);
    expect(resolution.slots.map((slot) => slot.segmentId)).toEqual(['project', 'project']);
    expect(resolution.slots[0].start).toBe(segments[1].text.indexOf(agentsSource().fragment));
    expect(resolution.slots[0].end).toBe(resolution.slots[0].start + agentsSource().fragment.length);
    expect(resolution.slots[0].tokens).toBe(20);
    assertRangesMatchEmission(segments, resolution);
  });

  it('同一路径来源只保留首个槽位', () => {
    const segments = projectSegments();
    const resolution = resolvePromptSourceSlots(segments, [
      agentsSource(),
      agentsSource({ id: 'file-2' }),
    ]);

    expect(resolution.unattributedCount).toBe(0);
    expect(resolution.slots).toHaveLength(1);
    expect(resolution.slots[0].source.id).toBe('file-1');
    assertRangesMatchEmission(segments, resolution);
  });

  it('片段缺失或跨段重复时保留在系统主体并计未归因', () => {
    const segments = projectSegments();
    segments[2] = { ...segments[2], text: `dynamic tail ${agentsSource().fragment}` };
    const resolution = resolvePromptSourceSlots(segments, [
      agentsSource(),
      skillSource({ fragment: 'not present' }),
    ]);

    expect(resolution.slots).toHaveLength(0);
    expect(resolution.unattributedCount).toBe(2);
  });

  it('同段重叠片段互斥，任何重叠都不归因', () => {
    const segments = projectSegments();
    segments[1] = { ...segments[1], text: 'shared body' };
    const resolution = resolvePromptSourceSlots(segments, [
      agentsSource({ fragment: 'shared body' }),
      skillSource({ fragment: 'shared body' }),
    ]);

    expect(resolution.slots).toHaveLength(0);
    expect(resolution.unattributedCount).toBe(2);
  });

  it('段内归因 token 合计不超过段预算，槽位区间保持原样', () => {
    const segments = projectSegments();
    const resolution = resolvePromptSourceSlots(segments, [
      agentsSource({ tokens: 39 }),
      skillSource({ tokens: 39 }),
    ]);

    const total = resolution.slots.reduce((sum, slot) => sum + slot.tokens, 0);
    expect(total).toBeLessThanOrEqual(segments[1].tokens);
    assertRangesMatchEmission(segments, resolution);
  });

  it('槽位按段下标与起点升序排列（便于报告与展示复用）', () => {
    const segments = projectSegments();
    const resolution = resolvePromptSourceSlots(segments, [
      skillSource(),
      agentsSource(),
    ]);

    expect(resolution.slots.map((slot) => `${slot.segmentIndex}:${slot.start}`)).toEqual([
      `1:${segments[1].text.indexOf(agentsSource().fragment)}`,
      `1:${segments[1].text.indexOf(skillSource().fragment)}`,
    ]);
  });
});
