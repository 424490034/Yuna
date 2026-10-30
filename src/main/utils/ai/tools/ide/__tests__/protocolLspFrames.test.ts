// info 内核 LSP 管理帧与事件帧协议层测试：类型守卫字段校验、联合类型收窄

import {
  isLspManageOp,
  isMainToWorkerFrame,
  isWorkerToMainFrame,
  type IdeLspEventFrame,
  type IdeLspManageFrame,
  type IdeLspManageResultFrame,
} from '../protocol';

// info lsp-manage 帧守卫校验
describe('lsp-sync / lsp-save 帧', () => {
  it('lsp-sync 帧合法（write/edit kind + flush）', () => {
    const frame = { op: 'lsp-sync', id: 10, absPath: 'D:/w/a.ts', content: 'export {};\n', cwd: 'D:/w', sessionKey: 't1', kind: 'write', flush: true };
    expect(isMainToWorkerFrame(frame)).toBe(true);
    expect(isMainToWorkerFrame({ ...frame, kind: 'edit', flush: false, id: 12 })).toBe(true);
  });

  it('lsp-sync 缺 sessionKey/kind/flush 拒绝', () => {
    expect(
      isMainToWorkerFrame({ op: 'lsp-sync', id: 11, absPath: 'D:/w/a.ts', content: 'x', cwd: 'D:/w' }),
    ).toBe(false);
    expect(
      isMainToWorkerFrame({ op: 'lsp-sync', id: 13, absPath: 'D:/w/a.ts', content: 'x', cwd: 'D:/w', sessionKey: 't1' }),
    ).toBe(false);
    expect(
      isMainToWorkerFrame({ op: 'lsp-sync', id: 14, absPath: 'D:/w/a.ts', content: 'x', cwd: 'D:/w', sessionKey: 't1', kind: 'write' }),
    ).toBe(false);
  });

  it('lsp-save 帧合法', () => {
    const frame = { op: 'lsp-save', id: 12, absPath: 'D:/w/a.ts', cwd: 'D:/w' };
    expect(isMainToWorkerFrame(frame)).toBe(true);
  });

  it('lsp-save 缺 cwd 拒绝', () => {
    const frame = { op: 'lsp-save', id: 13, absPath: 'D:/w/a.ts' };
    expect(isMainToWorkerFrame(frame)).toBe(false);
  });
});

// info lsp-manage 帧守卫校验
describe('lsp-manage 帧', () => {
  it('warmup 帧合法（含 cwd）', () => {
    const frame: IdeLspManageFrame = { op: 'lsp-manage', id: 1, manageOp: 'warmup', cwd: 'D:/w' };
    expect(isMainToWorkerFrame(frame)).toBe(true);
  });

  it('status 帧合法（无 cwd）', () => {
    const frame: IdeLspManageFrame = { op: 'lsp-manage', id: 2, manageOp: 'status' };
    expect(isMainToWorkerFrame(frame)).toBe(true);
  });

  it('非法 manageOp 拒绝', () => {
    const frame = { op: 'lsp-manage', id: 3, manageOp: 'bogus' };
    expect(isMainToWorkerFrame(frame)).toBe(false);
  });

  it('缺 id 拒绝', () => {
    const frame = { op: 'lsp-manage', manageOp: 'status' };
    expect(isMainToWorkerFrame(frame)).toBe(false);
  });

  it('isLspManageOp 守卫收窄', () => {
    expect(isLspManageOp('warmup')).toBe(true);
    expect(isLspManageOp('status')).toBe(true);
    expect(isLspManageOp('reload')).toBe(true);
    expect(isLspManageOp('shutdown')).toBe(true);
    expect(isLspManageOp('sync')).toBe(false);
    expect(isLspManageOp(42)).toBe(false);
  });
});

// info worker 下行 LSP 帧守卫校验
describe('worker 下行 LSP 帧', () => {
  it('deferred-diagnostics 事件合法', () => {
    const frame: IdeLspEventFrame = {
      type: 'lsp-event',
      event: 'deferred-diagnostics',
      payload: { path: 'a.ts' },
    };
    expect(isWorkerToMainFrame(frame)).toBe(true);
  });

  it('startup 事件合法（payload 任意）', () => {
    const frame: IdeLspEventFrame = { type: 'lsp-event', event: 'startup', payload: null };
    expect(isWorkerToMainFrame(frame)).toBe(true);
  });

  it('非法 event 拒绝', () => {
    const frame = { type: 'lsp-event', event: 'bogus', payload: null };
    expect(isWorkerToMainFrame(frame)).toBe(false);
  });

  it('manage-result 合法（最小字段）', () => {
    const frame: IdeLspManageResultFrame = { type: 'lsp-manage-result', id: 5, ok: true };
    expect(isWorkerToMainFrame(frame)).toBe(true);
  });

  it('manage-result 失败应答合法（含 error）', () => {
    const frame: IdeLspManageResultFrame = { type: 'lsp-manage-result', id: 6, ok: false, error: 'boom' };
    expect(isWorkerToMainFrame(frame)).toBe(true);
  });

  it('manage-result 缺 ok 拒绝', () => {
    const frame = { type: 'lsp-manage-result', id: 7 };
    expect(isWorkerToMainFrame(frame)).toBe(false);
  });

  it('manage-result 缺 id 拒绝', () => {
    const frame = { type: 'lsp-manage-result', ok: true };
    expect(isWorkerToMainFrame(frame)).toBe(false);
  });
});
