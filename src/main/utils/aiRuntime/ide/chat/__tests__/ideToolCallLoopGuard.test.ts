// info 工具调用死循环防护单测：参数规范化 hash / 连续计数 / 软纠正→硬停两段式 / 豁免名单
import { IdeToolCallLoopGuard } from '../ideToolCallLoopGuard';

describe('IdeToolCallLoopGuard', () => {
  it('首次调用放行（allow）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    expect(guard.record('read', { path: 'a.ts' }).kind).toBe('allow');
  });

  it('连续相同调用达阈值触发软纠正（redirect）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'foo' });
    const third = guard.record('grep', { pattern: 'foo' });
    expect(third.kind).toBe('redirect');
    expect((third as { message: string }).message).toContain('loop-guard');
  });

  it('参数不同不累计连续计数', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'bar' });
    const third = guard.record('grep', { pattern: 'foo' });
    expect(third.kind).toBe('allow');
  });

  it('穿插其他工具调用重置连续计数', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'foo' });
    guard.record('read', { path: 'a.ts' });
    const fourth = guard.record('grep', { pattern: 'foo' });
    expect(fourth.kind).toBe('allow');
  });

  it('参数 key 顺序不同视为相同调用（规范化）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('write', { path: 'a.ts', content: 'x' });
    guard.record('write', { content: 'x', path: 'a.ts' });
    const third = guard.record('write', { path: 'a.ts', content: 'x' });
    expect(third.kind).toBe('redirect');
  });

  it('软纠正后重新武装：再次达到阈值触发硬停（halt）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'foo' });
    expect(guard.record('grep', { pattern: 'foo' }).kind).toBe('redirect');
    // info 软纠正后模型继续相同调用：再次累计达阈值 → 硬停
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'foo' });
    expect(guard.record('grep', { pattern: 'foo' }).kind).toBe('halt');
  });

  it('豁免工具调用放行且不影响连续计数状态', () => {
    const guard = new IdeToolCallLoopGuard({
      threshold: 3,
      exemptTools: ['wait'],
    });
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'foo' });
    // info 豁免工具穿插：不打断连续计数（两次 grep + 豁免 + 第三次 grep → redirect）
    expect(guard.record('wait', { ms: 1000 }).kind).toBe('allow');
    expect(guard.record('grep', { pattern: 'foo' }).kind).toBe('redirect');
  });

  it('阈值下限钳制：threshold=0 按 1 生效（首次即 redirect）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 0 });
    expect(guard.record('grep', { pattern: 'foo' }).kind).toBe('redirect');
  });

  it('换工具调用重置计数（不同工具名 hash 不同）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'foo' });
    guard.record('glob', { pattern: 'foo' });
    expect(guard.record('grep', { pattern: 'foo' }).kind).toBe('allow');
  });

  it('redirect 消息携带工具名与次数', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('grep', { pattern: 'foo' });
    guard.record('grep', { pattern: 'foo' });
    const verdict = guard.record('grep', { pattern: 'foo' });
    const message = (verdict as { message: string }).message;
    expect(message).toContain('grep');
    expect(message).toContain('3');
  });

  it('近重复（同工具、参数高度相似）累计达阈值触发软纠正', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    // info 10 个字段每次仅 1 个不同 → Jaccard = 9/11 ≈ 0.818 ≥ 0.8 命中近重复
    const base = { path: 'a.ts', a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 };
    guard.record('edit', { ...base, i: 9 });
    guard.record('edit', { ...base, i: 10 });
    const third = guard.record('edit', { ...base, i: 11 });
    expect(third.kind).toBe('redirect');
  });

  it('参数差异过大不构成近重复（不同路径不误判）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.record('read', { path: 'a.ts' });
    guard.record('read', { path: 'b.ts' });
    expect(guard.record('read', { path: 'c.ts' }).kind).toBe('allow');
  });
});
