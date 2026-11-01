/**
 * 会话管理器断点面单测（无会话 pending 写入/移除/列出 + 变更事件 + dispose 清理）
 *
 * @jest-environment node
 */

import {
  DapSessionManager,
  type DapSessionChange,
} from '../dapSessionManager';

/** 构造管理器并收集变更事件 */
function setup(): {
  manager: DapSessionManager;
  changes: DapSessionChange[];
} {
  const manager = new DapSessionManager();
  const changes: DapSessionChange[] = [];
  manager.onChange((change) => changes.push(change));
  return { manager, changes };
}

describe('DapSessionManager 断点面（无会话 pending）', () => {
  it('无会话 setBreakpoint 写入待应用表并返回该项', async () => {
    const { manager } = setup();
    const body = (await manager.setBreakpoint('/w/main.py', 12, 'x > 1', undefined, 't1')) as {
      pending?: boolean;
      breakpoints: Array<{ file: string; line: number; condition?: string }>;
    };
    expect(body.pending).toBe(true);
    expect(body.breakpoints).toHaveLength(1);
    expect(body.breakpoints[0]).toMatchObject({ line: 12, condition: 'x > 1' });
    expect(manager.listPendingBreakpoints('t1')).toEqual([
      { file: body.breakpoints[0].file, line: 12, condition: 'x > 1' },
    ]);
  });

  it('同文件同位置覆盖且按行号排序', async () => {
    const { manager } = setup();
    await manager.setBreakpoint('/w/main.py', 20, undefined, undefined, 't1');
    await manager.setBreakpoint('/w/main.py', 5, undefined, undefined, 't1');
    await manager.setBreakpoint('/w/main.py', 20, 'x === 2', undefined, 't1');
    const items = manager.listPendingBreakpoints('t1');
    expect(items.map((item) => item.line)).toEqual([5, 20]);
    expect(items[1].condition).toBe('x === 2');
  });

  it('待应用断点按线程隔离并按文件过滤', async () => {
    const { manager } = setup();
    await manager.setBreakpoint('/w/a.py', 1, undefined, undefined, 't1');
    await manager.setBreakpoint('/w/b.py', 2, undefined, undefined, 't1');
    await manager.setBreakpoint('/w/a.py', 3, undefined, undefined, 't2');
    expect(manager.listPendingBreakpoints('t1')).toHaveLength(2);
    expect(manager.listPendingBreakpoints('t1', '/w/a.py').map((item) => item.line)).toEqual([1]);
    expect(manager.listPendingBreakpoints('t2', '/w/a.py').map((item) => item.line)).toEqual([3]);
  });

  it('无会话 removeBreakpoint 移除待应用断点', async () => {
    const { manager } = setup();
    await manager.setBreakpoint('/w/main.py', 12, undefined, undefined, 't1');
    await manager.removeBreakpoint('/w/main.py', 12, 't1');
    expect(manager.listPendingBreakpoints('t1')).toEqual([]);
  });

  it('pending 写入/移除均发出 breakpointsChanged 事件（无会话摘要）', async () => {
    const { manager, changes } = setup();
    await manager.setBreakpoint('/w/main.py', 12, undefined, undefined, 't1');
    await manager.removeBreakpoint('/w/main.py', 12, 't1');
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ kind: 'breakpointsChanged', threadId: 't1' });
    expect(changes[0].summary).toBeUndefined();
    expect(changes[1]).toMatchObject({ kind: 'breakpointsChanged', threadId: 't1' });
  });

  it('disposeThread 清空该线程待应用断点', async () => {
    const { manager } = setup();
    await manager.setBreakpoint('/w/main.py', 12, undefined, undefined, 't1');
    manager.disposeThread('t1');
    expect(manager.listPendingBreakpoints('t1')).toEqual([]);
  });

  it('无会话会话断点表与待应用表互不混用', async () => {
    const { manager } = setup();
    await manager.setBreakpoint('/w/main.py', 12, undefined, undefined, 't1');
    expect(manager.listSourceBreakpoints('t1')).toEqual([]);
    expect(manager.listSourceBreakpoints()).toEqual([]);
    expect(manager.listPendingBreakpoints('t1')).toHaveLength(1);
  });
});
