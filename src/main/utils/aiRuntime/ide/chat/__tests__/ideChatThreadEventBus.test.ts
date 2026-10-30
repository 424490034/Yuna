/**
 * 线程事件总线单测：订阅收事件、取消后不再收、订阅者异常隔离、按线程隔离。
 */

import {
  emitIdeChatThreadEvent,
  subscribeIdeChatThreadEvents,
} from '../ideChatThreadEventBus';

describe('ideChatThreadEventBus', () => {
  it('订阅后收到线程事件，取消订阅后不再收到', () => {
    const sink = jest.fn();
    const unsubscribe = subscribeIdeChatThreadEvents('thread-a', sink);

    emitIdeChatThreadEvent('thread-a', { type: 'delta', threadId: 'thread-a' });
    expect(sink).toHaveBeenCalledTimes(1);

    unsubscribe();
    emitIdeChatThreadEvent('thread-a', { type: 'done', threadId: 'thread-a' });
    expect(sink).toHaveBeenCalledTimes(1);
  });

  it('只投递给目标线程的订阅者', () => {
    const sinkA = jest.fn();
    const sinkB = jest.fn();
    const offA = subscribeIdeChatThreadEvents('thread-a', sinkA);
    const offB = subscribeIdeChatThreadEvents('thread-b', sinkB);

    emitIdeChatThreadEvent('thread-a', { type: 'delta', threadId: 'thread-a' });

    expect(sinkA).toHaveBeenCalledTimes(1);
    expect(sinkB).not.toHaveBeenCalled();
    offA();
    offB();
  });

  it('单个订阅者抛错不影响其他订阅者', () => {
    const failing = jest.fn(() => {
      throw new Error('sink failed');
    });
    const healthy = jest.fn();
    const offFailing = subscribeIdeChatThreadEvents('thread-c', failing);
    const offHealthy = subscribeIdeChatThreadEvents('thread-c', healthy);

    expect(() =>
      emitIdeChatThreadEvent('thread-c', { type: 'delta', threadId: 'thread-c' }),
    ).not.toThrow();
    expect(failing).toHaveBeenCalledTimes(1);
    expect(healthy).toHaveBeenCalledTimes(1);
    offFailing();
    offHealthy();
  });

  it('重复取消订阅幂等', () => {
    const sink = jest.fn();
    const unsubscribe = subscribeIdeChatThreadEvents('thread-d', sink);

    unsubscribe();
    expect(() => unsubscribe()).not.toThrow();
    emitIdeChatThreadEvent('thread-d', { type: 'delta', threadId: 'thread-d' });
    expect(sink).not.toHaveBeenCalled();
  });
});
