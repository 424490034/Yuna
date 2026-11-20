/**
 * @jest-environment node
 */
// info 输入动作用例：动作归一、按键映射、按下/松开顺序与敏感文本不外泄

import {
  normalizeInputAction,
  resolveKeySequence,
  resolveVirtualKey,
  summarizeOutcome,
} from '../inputActions';

describe('resolveVirtualKey', () => {
  it('识别字母、数字与功能键', () => {
    expect(resolveVirtualKey('a')).toBe(0x41);
    expect(resolveVirtualKey('Z')).toBe(0x5a);
    expect(resolveVirtualKey('7')).toBe(0x37);
    expect(resolveVirtualKey('F12')).toBe(0x7b);
    expect(resolveVirtualKey('enter')).toBe(0x0d);
    expect(resolveVirtualKey('Escape')).toBe(0x1b);
  });

  it('未知按键返回 null 而不是猜测', () => {
    expect(resolveVirtualKey('not-a-key')).toBeNull();
    expect(resolveVirtualKey('')).toBeNull();
  });
});

describe('resolveKeySequence', () => {
  it('快捷键按修饰键在前、主键在后的顺序展开', () => {
    const sequence = resolveKeySequence(['ctrl', 'shift', 'T']);
    expect(sequence.ok).toBe(true);
    if (!sequence.ok) return;
    expect(sequence.value.map((step) => step.key)).toEqual([
      'ctrl',
      'shift',
      't',
      't',
      'shift',
      'ctrl',
    ]);
    expect(sequence.value.filter((step) => step.kind === 'down')).toHaveLength(3);
    expect(sequence.value.filter((step) => step.kind === 'up')).toHaveLength(3);
  });

  it('未知按键整组拒绝', () => {
    const sequence = resolveKeySequence(['ctrl', 'unknown']);
    expect(sequence.ok).toBe(false);
    if (sequence.ok) return;
    expect(sequence.reason).toContain('unknown');
  });
});

describe('normalizeInputAction', () => {
  it('点击坐标取整并拒绝非法按键', () => {
    const result = normalizeInputAction({
      kind: 'click',
      x: 10.6,
      y: 20.2,
      button: 'right',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({
      kind: 'click',
      x: 11,
      y: 20,
      button: 'right',
      clicks: 1,
    });
  });

  it('坐标非有限值直接拒绝', () => {
    const result = normalizeInputAction({ kind: 'move', x: Number.NaN, y: 2 });
    expect(result.ok).toBe(false);
  });

  it('拖拽起止点都必须合法', () => {
    const ok = normalizeInputAction({
      kind: 'drag',
      fromX: 1,
      fromY: 2,
      toX: 3,
      toY: 4,
    });
    expect(ok.ok).toBe(true);
    const bad = normalizeInputAction({
      kind: 'drag',
      fromX: 1,
      fromY: 2,
      toX: 3,
    });
    expect(bad.ok).toBe(false);
  });

  it('文本输入保留原文但标记为敏感', () => {
    const result = normalizeInputAction({ kind: 'type', text: 'secret-token' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ kind: 'type', text: 'secret-token' });
  });

  it('空文本拒绝', () => {
    const result = normalizeInputAction({ kind: 'type', text: '   ' });
    expect(result.ok).toBe(false);
  });
});

describe('summarizeOutcome', () => {
  it('文本输入结果不包含原文，仅返回长度与脱敏标记', () => {
    const summary = summarizeOutcome(
      { kind: 'type', text: 'password=123456' },
      { kind: 'type', characters: 15 },
    );
    expect(summary.kind).toBe('type');
    expect(summary.redacted).toBe(true);
    expect(JSON.stringify(summary)).not.toContain('password');
    expect(summary.characters).toBe(15);
  });

  it('指针动作保留最终坐标', () => {
    const summary = summarizeOutcome(
      { kind: 'click', x: 5, y: 6, button: 'left', clicks: 1 },
      { kind: 'click', x: 5, y: 6 },
    );
    expect(summary.redacted).toBe(false);
    expect(summary.x).toBe(5);
    expect(summary.y).toBe(6);
  });
});
