// info PermissionRouter 测试：排队/同 id 取消旧/epoch 校验/超时扫描/cancelAll/到达回调

import { createPermissionRouter } from '../permission-router';
import type { PendingPermission } from '../../../../shared/types/codeCliAcp';

// info 构造权限请求参数
function makeReq(overrides?: Partial<{ toolCallId: string; kind: string; subject?: string }>) {
  return {
    toolCallId: overrides?.toolCallId ?? 'tc1',
    kind: overrides?.kind ?? 'edit',
    subject: overrides?.subject,
    options: [
      { optionId: 'allow_once', name: '允许一次', kind: 'allow_once' as const },
      { optionId: 'reject_once', name: '拒绝一次', kind: 'reject_once' as const },
    ],
  };
}

describe('createPermissionRouter', () => {
  // info enqueue 推送 onPendingChange，listPending 返回挂起列表
  it('enqueue 后触发 onPendingChange 且 listPending 返回条目', () => {
    const changes: { threadId: string; count: number }[] = [];
    const router = createPermissionRouter((threadId, list) => changes.push({ threadId, count: list.length }));
    const responded: (string | null)[] = [];
    router.enqueue('t1', makeReq(), (v) => responded.push(v));
    expect(changes.at(-1)?.count).toBe(1);
    const list = router.listPending('t1');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ toolCallId: 'tc1', epoch: 1 });
  });

  // info 同 toolCallId 二次 enqueue 自动取消旧 responder
  it('同 toolCallId 二次 enqueue 旧 respond(null)', () => {
    const router = createPermissionRouter(jest.fn());
    const responded: (string | null)[] = [];
    router.enqueue('t1', makeReq(), (v) => responded.push(v));
    router.enqueue('t1', makeReq(), () => undefined);
    expect(responded).toEqual([null]);
    expect(router.listPending('t1')).toHaveLength(1);
  });

  // info confirm：epoch 匹配才 resolve 并移除
  it('confirm epoch 匹配 resolve 并移除', () => {
    const router = createPermissionRouter(jest.fn());
    const responded: (string | null)[] = [];
    router.enqueue('t1', makeReq(), (v) => responded.push(v));
    const ok = router.confirm('t1', 'tc1', 'allow_once', router.listPending('t1')[0]?.epoch ?? -1);
    expect(ok).toBe(true);
    expect(responded).toEqual(['allow_once']);
    expect(router.listPending('t1')).toHaveLength(0);
  });

  // info confirm：epoch 不匹配返回 false 不动作
  it('confirm epoch 不匹配返回 false', () => {
    const router = createPermissionRouter(jest.fn());
    const responded: (string | null)[] = [];
    router.enqueue('t1', makeReq(), (v) => responded.push(v));
    const ok = router.confirm('t1', 'tc1', 'allow_once', 999);
    expect(ok).toBe(false);
    expect(responded).toEqual([]);
    expect(router.listPending('t1')).toHaveLength(1);
  });

  // info 超时扫描：30 分钟到期自动 reject_once 并移除
  it('超时扫描到期自动 reject_once', () => {
    jest.useFakeTimers();
    const now = { t: 1_000_000 };
    const router = createPermissionRouter(jest.fn(), () => now.t);
    const responded: (string | null)[] = [];
    router.enqueue('t1', makeReq(), (v) => responded.push(v));
    router.startTimeoutScanner();
    // info 推进 31 分钟
    now.t += 31 * 60 * 1000;
    jest.advanceTimersByTime(61_000);
    expect(responded).toEqual(['reject_once']);
    expect(router.listPending('t1')).toHaveLength(0);
    jest.useRealTimers();
  });

  // info cancelAll：全部 respond(null) 并清空
  it('cancelAll 全部取消', () => {
    const router = createPermissionRouter(jest.fn());
    const responded: (string | null)[] = [];
    router.enqueue('t1', makeReq({ toolCallId: 'a' }), (v) => responded.push(v));
    router.enqueue('t1', makeReq({ toolCallId: 'b' }), (v) => responded.push(v));
    router.cancelAll('t1');
    expect(responded).toEqual([null, null]);
    expect(router.listPending('t1')).toHaveLength(0);
  });

  // info 不同 threadId 隔离
  it('不同 threadId 权限互相隔离', () => {
    const router = createPermissionRouter(jest.fn());
    router.enqueue('t1', makeReq(), () => undefined);
    expect(router.listPending('t2')).toHaveLength(0);
    router.cancelAll('t2');
    expect(router.listPending('t1')).toHaveLength(1);
  });

  // info epoch 单调递增（跨请求）
  it('epoch 跨请求单调递增', () => {
    const router = createPermissionRouter(jest.fn());
    router.enqueue('t1', makeReq({ toolCallId: 'a' }), () => undefined);
    router.enqueue('t1', makeReq({ toolCallId: 'b' }), () => undefined);
    const list: PendingPermission[] = router.listPending('t1');
    expect(list[0]?.epoch).toBe(1);
    expect(list[1]?.epoch).toBe(2);
  });
});
