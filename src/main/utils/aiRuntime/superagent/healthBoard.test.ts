// info 健康项注册表单测：句柄认领、重复认领抛错、release 后 set 变 no-op

import { createHealthBoard } from './healthBoard';

describe('健康项注册表', () => {
  it('认领后可读写，all 反映最新值', () => {
    const board = createHealthBoard();
    const entry = board.claim('runtime', { state: 'starting' });
    expect(entry.get()?.state).toBe('starting');
    entry.set({ state: 'ready', detail: 'ok' });
    expect(board.all.runtime).toEqual({ state: 'ready', detail: 'ok' });
  });

  it('同一项名重复认领直接抛错', () => {
    const board = createHealthBoard();
    board.claim('worker');
    // info 两个模块报同一项会互相覆盖，启动期就该暴露
    expect(() => board.claim('worker')).toThrow(/reported by another part/);
  });

  it('release 后该健康项被移除，且 set 变成 no-op', () => {
    const board = createHealthBoard();
    const entry = board.claim('evals', { state: 'ready' });
    entry.release();
    expect(board.all.evals).toBeUndefined();
    expect(board.claimedNames()).not.toContain('evals');

    // info 卸载后残留的异步回调不应让健康项幽灵复活
    entry.set({ state: 'error', detail: 'late callback' });
    expect(board.all.evals).toBeUndefined();
  });

  it('release 后可以重新认领同一项名', () => {
    const board = createHealthBoard();
    board.claim('sync:feishu').release();
    const again = board.claim('sync:feishu', { state: 'ready' });
    expect(again.get()?.state).toBe('ready');
  });

  it('重复 release 无害', () => {
    const board = createHealthBoard();
    const entry = board.claim('models');
    entry.release();
    expect(() => entry.release()).not.toThrow();
  });

  it('all 返回快照，外部修改不影响注册表', () => {
    const board = createHealthBoard();
    board.claim('runtime', { state: 'ready' });
    const snapshot = board.all as Record<string, { state: string }>;
    snapshot.runtime = { state: 'error' };
    expect(board.all.runtime?.state).toBe('ready');
  });

  it('多个项互不干扰', () => {
    const board = createHealthBoard();
    const a = board.claim('assessment');
    const b = board.claim('launch');
    a.set({ state: 'error', detail: 'a failed' });
    b.set({ state: 'ready' });
    expect(board.all.assessment?.state).toBe('error');
    expect(board.all.launch?.state).toBe('ready');
    expect(board.claimedNames().sort()).toEqual(['assessment', 'launch']);
  });
});
