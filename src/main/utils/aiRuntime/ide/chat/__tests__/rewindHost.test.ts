/**
 * 轮内回退登记与收口测试（A1.4）
 */
import {
  pendInTurnRewind,
  registerInTurnRewindExecutor,
  settleInTurnRewind,
  type InTurnRewindRequest,
  type RewindResult,
} from '../rewindHost';

/** 清空登记表（模块级状态隔离：清空测试涉及的全部线程） */
async function resetPending(): Promise<void> {
  for (const threadId of ['thread-a', 'thread-b', 'thread-c']) {
    await settleInTurnRewind(threadId);
  }
}

describe('轮内回退登记与收口', () => {
  beforeEach(async () => {
    registerInTurnRewindExecutor(null);
    await resetPending();
  });

  it('无登记时收口返回 null 且不触碰执行器', async () => {
    let calls = 0;
    registerInTurnRewindExecutor(async () => {
      calls += 1;
      return { ok: true };
    });
    expect(await settleInTurnRewind('thread-idle')).toBeNull();
    expect(calls).toBe(0);
  });

  it('登记后收口消费登记并携带窗口 id 调用执行器', async () => {
    const seen: InTurnRewindRequest[] = [];
    registerInTurnRewindExecutor(async (request) => {
      seen.push(request);
      return { ok: true, report: '已回退' };
    });
    pendInTurnRewind('thread-a', 'msg-1', 'win-1');
    const result: RewindResult | null = await settleInTurnRewind('thread-a');
    expect(seen).toEqual([{ threadId: 'thread-a', targetMessageId: 'msg-1', yunaWinId: 'win-1' }]);
    expect(result).toMatchObject({ ok: true, report: '已回退' });
    // info 收口即消费：二次收口无登记
    expect(await settleInTurnRewind('thread-a')).toBeNull();
  });

  it('同线程重复登记时收口消费最后一次（last-wins）', async () => {
    const seen: InTurnRewindRequest[] = [];
    registerInTurnRewindExecutor(async (request) => {
      seen.push(request);
      return { ok: true };
    });
    // info 同线程两次登记：仅保留最后一次登记目标
    pendInTurnRewind('thread-a', 'msg-old', 'win-old');
    pendInTurnRewind('thread-a', 'msg-new', 'win-new');
    expect(await settleInTurnRewind('thread-a')).toMatchObject({ ok: true });
    expect(seen).toEqual([{ threadId: 'thread-a', targetMessageId: 'msg-new', yunaWinId: 'win-new' }]);
    // info 消费后登记表清空：旧登记不复活
    expect(await settleInTurnRewind('thread-a')).toBeNull();
  });

  it('检查点模式登记携带报告与标记', async () => {
    const seen: InTurnRewindRequest[] = [];
    registerInTurnRewindExecutor(async (request) => {
      seen.push(request);
      return { ok: true };
    });
    pendInTurnRewind('thread-b', '', 'win-1', { fromCheckpoint: true, report: 'findings' });
    expect(await settleInTurnRewind('thread-b')).toMatchObject({ ok: true });
    expect(seen).toEqual([
      {
        threadId: 'thread-b',
        targetMessageId: '',
        yunaWinId: 'win-1',
        fromCheckpoint: true,
        report: 'findings',
      },
    ]);
  });

  it('执行器未注册时收口消费登记并返回不可用', async () => {
    pendInTurnRewind('thread-b', 'msg-2', 'win-2');
    expect(await settleInTurnRewind('thread-b')).toMatchObject({ ok: false, error: 'rewind-unavailable' });
    expect(await settleInTurnRewind('thread-b')).toBeNull();
  });

  it('执行器失败时收口透传失败结果且不重试', async () => {
    let calls = 0;
    registerInTurnRewindExecutor(async () => {
      calls += 1;
      return { ok: false, error: 'chat-in-flight' };
    });
    pendInTurnRewind('thread-c', 'msg-3', 'win-3');
    expect(await settleInTurnRewind('thread-c')).toMatchObject({ ok: false, error: 'chat-in-flight' });
    expect(calls).toBe(1);
  });
});
