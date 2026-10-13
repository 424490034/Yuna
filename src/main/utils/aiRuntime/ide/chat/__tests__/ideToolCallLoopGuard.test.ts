// info ideToolCallLoopGuard 单测：跨轮集合规范化 / 连续轮计数 / 达阈值检测 / 豁免 / 重定向渲染
import { IdeToolCallLoopGuard, renderLoopRedirect } from '../ideToolCallLoopGuard';

const calls = (...items: Array<{ name: string; args: unknown }>) => items;

describe('IdeToolCallLoopGuard（跨轮）', () => {
  it('首轮记录不触发（allow）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    expect(guard.recordTurn(calls({ name: 'read', args: { path: 'a.ts' } }))).toBeNull();
  });

  it('连续 3 轮相同集合达阈值触发检测', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    const detection = guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    expect(detection).not.toBeNull();
    expect(detection?.toolName).toBe('grep');
    expect(detection?.count).toBe(3);
  });

  it('参数 key 顺序不同视为同一集合（规范化）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    guard.recordTurn(calls({ name: 'write', args: { path: 'a.ts', content: 'x' } }));
    const detection = guard.recordTurn(calls({ name: 'write', args: { content: 'x', path: 'a.ts' } }));
    expect(detection).not.toBeNull();
  });

  it('不同集合重置连续计数', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 3 });
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    expect(guard.recordTurn(calls({ name: 'read', args: { path: 'a.ts' } }))).toBeNull();
    // info 换集合后再回到 grep：计数从 1 重新开始，未达阈值
    expect(guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }))).toBeNull();
  });

  it('多工具轮：整轮集合相同才累计（集合比对，非单工具）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2 });
    guard.recordTurn(calls({ name: 'read', args: { path: 'a' } }, { name: 'grep', args: { q: 'x' } }));
    const detection = guard.recordTurn(
      calls({ name: 'grep', args: { q: 'x' } }, { name: 'read', args: { path: 'a' } }),
    );
    expect(detection).not.toBeNull();
  });

  it('空轮 / 全豁免轮不参与检测并重置序列', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 2, exemptTools: ['wait'] });
    guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }));
    expect(guard.recordTurn(calls({ name: 'wait', args: { ms: 1 } }))).toBeNull();
    expect(guard.recordTurn(calls())).toBeNull();
    // info 重置后未达阈值
    expect(guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }))).toBeNull();
  });

  it('阈值下限钳制：threshold=0 按 1 生效（首轮即检测）', () => {
    const guard = new IdeToolCallLoopGuard({ threshold: 0 });
    expect(guard.recordTurn(calls({ name: 'grep', args: { pattern: 'foo' } }))).not.toBeNull();
  });
});

describe('renderLoopRedirect', () => {
  it('输出 system-interrupt 重定向且含工具名与次数', () => {
    const text = renderLoopRedirect({ toolName: 'grep', count: 3, argumentsSummary: '{"pattern":"foo"}' });
    expect(text).toContain('<system-interrupt reason="tool_call_loop_detected">');
    expect(text).toContain('grep');
    expect(text).toContain('3');
    expect(text).toContain('NEVER call');
  });
});
