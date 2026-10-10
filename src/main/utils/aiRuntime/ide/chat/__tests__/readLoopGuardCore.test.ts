/**
 * readLoopGuardCore 测试 — 连续相同读取的环路提示语义
 */
import {
  fnv1aHash,
  ReadLoopTracker,
  READ_LOOP_NOTICE,
  READ_LOOP_THRESHOLD,
} from '../readLoopGuardCore';

describe('fnv1aHash', () => {
  it('相同输入同指纹，不同输入不同指纹', () => {
    expect(fnv1aHash('abc')).toBe(fnv1aHash('abc'));
    expect(fnv1aHash('abc')).not.toBe(fnv1aHash('abd'));
  });
});

describe('ReadLoopTracker', () => {
  it('连续相同读取达到阈值 → 注入环路提示', () => {
    const tracker = new ReadLoopTracker();
    expect(tracker.record('t1', 'a.ts', 'output')).toBeNull();
    expect(tracker.record('t1', 'a.ts', 'output')).toBeNull();
    expect(tracker.record('t1', 'a.ts', 'output')).toBe(READ_LOOP_NOTICE);
  });

  it('内容变化 → 重置计数', () => {
    const tracker = new ReadLoopTracker();
    tracker.record('t1', 'a.ts', 'v1');
    tracker.record('t1', 'a.ts', 'v1');
    // info 第三次读到新内容：不提示且重新计数
    expect(tracker.record('t1', 'a.ts', 'v2')).toBeNull();
    expect(tracker.record('t1', 'a.ts', 'v2')).toBeNull();
    expect(tracker.record('t1', 'a.ts', 'v2')).toBe(READ_LOOP_NOTICE);
  });

  it('不同路径独立计数', () => {
    const tracker = new ReadLoopTracker();
    tracker.record('t1', 'a.ts', 'same');
    tracker.record('t1', 'b.ts', 'same');
    expect(tracker.record('t1', 'a.ts', 'same')).toBeNull();
    expect(tracker.record('t1', 'b.ts', 'same')).toBeNull();
    expect(tracker.record('t1', 'a.ts', 'same')).toBe(READ_LOOP_NOTICE);
  });

  it('不同线程隔离', () => {
    const tracker = new ReadLoopTracker();
    tracker.record('t1', 'a.ts', 'same');
    tracker.record('t2', 'a.ts', 'same');
    expect(tracker.record('t1', 'a.ts', 'same')).toBeNull();
    expect(tracker.record('t2', 'a.ts', 'same')).toBeNull();
  });

  it('阈值常量语义为 3', () => {
    expect(READ_LOOP_THRESHOLD).toBe(3);
  });

  it('disposeThread 清空该线程记录（删除联动）', () => {
    const tracker = new ReadLoopTracker();
    tracker.record('t1', 'a.ts', 'same');
    tracker.record('t1', 'a.ts', 'same');
    tracker.disposeThread('t1');
    expect(tracker.record('t1', 'a.ts', 'same')).toBeNull();
  });
});
