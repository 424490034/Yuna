/** IDE session driver 的真实线程快照与提交通道回归。 */
import type { ChatMessage, ThreadInfo } from '../../../../../../../../agent-chat/src/types/threadTypes';
import { DshIdeSessionDriver } from '../dshIdeSessionDriver';
import type { DshIdeSessionDriverHost } from '../dshIdeSessionDriver';
import type { DshSessionGenerationOwner, DshSubmissionObserver } from '../../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 构造完整线程摘要，未指定字段使用 IDE 的稳定默认值。 */
function thread(overrides: Partial<ThreadInfo> = {}): ThreadInfo {
  return {
    id: 'thread-1', title: 'Thread', updatedAt: 1, previewCount: 0,
    hasUserMessages: false, isAwaitingReply: false, ...overrides,
  };
}

/** 构造通过真实 IDE 通道响应请求的观察宿主。 */
function host(invoke: jest.Mock): DshIdeSessionDriverHost {
  return { invoke, subscribeChat: () => () => undefined };
}

/** 构造当前仍存活的会话代际。 */
function owner(): DshSessionGenerationOwner {
  return { sessionId: 'thread-1', isLive: () => true };
}

describe('DshIdeSessionDriver', () => {
  it('线程与消息更新保持同一个 driver 和 snapshot 身份', () => {
    const driver = new DshIdeSessionDriver('thread-1', host(jest.fn()));
    const initialSnapshotMethod = driver.snapshot.getSnapshot;
    const initialSubscribe = driver.snapshot.subscribe;

    driver.update({ sessionId: 'thread-1', thread: thread() });
    driver.update({ sessionId: 'thread-1', thread: thread({ title: 'Next' }), messages: [] });

    expect(driver.snapshot.getSnapshot).toBe(initialSnapshotMethod);
    expect(driver.snapshot.subscribe).toBe(initialSubscribe);
    expect(driver.snapshot.getSnapshot()).toMatchObject({ sessionId: 'thread-1', openState: 'open' });
  });

  it('未载入消息保持 cold，不以空消息数组假装历史已打开', () => {
    const driver = new DshIdeSessionDriver('thread-1', host(jest.fn()));
    driver.update({ sessionId: 'thread-1', thread: thread({ hasUserMessages: true }) });

    expect(driver.snapshot.getSnapshot()).toMatchObject({
      openState: 'cold', blank: false, promptAttempted: true,
    });
  });

  it('运行、首轮等待、失败正文与错误详情映射到公开快照', () => {
    const driver = new DshIdeSessionDriver('thread-1', host(jest.fn()));
    driver.update({ sessionId: 'thread-1', thread: thread({ hasUserMessages: true, isAwaitingReply: true }) });
    expect(driver.snapshot.getSnapshot()).toMatchObject({ running: true, awaitingFirstTurn: false });

    driver.update({
      sessionId: 'thread-1',
      thread: thread({ hasUserMessages: true, turnStatus: 'error' }),
      messages: [{ role: 'assistant', content: 'provider failed' }],
    });
    expect(driver.snapshot.getSnapshot()).toMatchObject({ running: false, lastAgentError: 'provider failed' });

    driver.update({
      sessionId: 'thread-1',
      thread: thread({ hasUserMessages: true, turnStatus: 'error' }),
      messages: [{ role: 'assistant', content: ' ', error: { detail: 'transport failed' } }],
    });
    expect(driver.snapshot.getSnapshot().lastAgentError).toBe('transport failed');
  });

  it('首轮仍在等待时同时标记 running 与 awaitingFirstTurn', () => {
    const driver = new DshIdeSessionDriver('thread-1', host(jest.fn()));
    driver.update({ sessionId: 'thread-1', thread: thread({ isAwaitingReply: true }), messages: [] });

    expect(driver.snapshot.getSnapshot()).toMatchObject({
      blank: true, running: true, awaitingFirstTurn: true, promptAttempted: false,
    });
  });

  it('真实用户消息更新快照，目录移除后标记 removed', () => {
    const messages: ChatMessage[] = [{ role: 'user', content: 'hello', dshRequestId: 'request-1' }];
    const driver = new DshIdeSessionDriver('thread-1', host(jest.fn()));
    driver.update({ sessionId: 'thread-1', thread: thread(), messages });

    expect(driver.snapshot.getSnapshot()).toMatchObject({ blank: false, promptAttempted: true });

    driver.update({ sessionId: 'thread-1', thread: undefined });
    expect(driver.snapshot.getSnapshot()).toMatchObject({ removed: true, running: false, openState: 'cold' });
  });

  it('忽略其他 sessionId 的误投更新', () => {
    const driver = new DshIdeSessionDriver('thread-1', host(jest.fn()));
    driver.update({ sessionId: 'thread-1', thread: thread() });
    const before = driver.snapshot.getSnapshot();
    driver.update({ sessionId: 'thread-2', thread: undefined });

    expect(driver.snapshot.getSnapshot()).toBe(before);
  });

  it('prompt 与提交观察委托给真实 IDE 队列通道', async () => {
    const invoke = jest.fn().mockResolvedValue({ ok: true });
    const driver = new DshIdeSessionDriver('thread-1', host(invoke));
    const accepted = jest.fn();
    const observed = jest.fn();
    const observer: DshSubmissionObserver = { accepted, observed };
    const dispose = driver.watchSubmission({
      requestId: 'request-1', placement: 'queued', observer, owner: owner(),
    });

    await expect(driver.prompt({
      content: [{ type: 'text', text: 'hello' }], mode: 'queue', placement: 'queued', signal: undefined,
      requestId: 'request-1', owner: owner(),
    })).resolves.toEqual({ ok: true, value: { accepted: true } });

    expect(invoke).toHaveBeenCalledWith('queue:enqueue', expect.objectContaining({
      threadId: 'thread-1', text: 'hello', dshRequestId: 'request-1',
    }));
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(observed).not.toHaveBeenCalled();
    dispose();
  });
});
