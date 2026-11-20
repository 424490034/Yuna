/**
 * discussionEventBus 进程内事件总线测试
 *
 * 覆盖四个关键面：
 * - publish 广播到所有订阅者
 * - unsubscribe 退订后不再收到事件
 * - 单监听器抛错不影响其他监听器
 * - 无订阅时 publish 不抛错
 */

import type { DiscussionEvent } from '../../../../../../../shared/ide/discussionSettings';
import { discussionEventBus } from '../discussionEventBus';

/** 构造最简事件（事件域字段在总线层不感知，仅透传） */
function makeEvent(): DiscussionEvent {
  return { type: 'state', phase: 'listening', elapsedSec: 1 };
}

beforeEach(() => {
  // info 通过退订全部活跃监听器还原隔离（总线为模块级单例）
  discussionEventBus.resetListeners();
});

describe('discussionEventBus', () => {
  it('publish 广播到所有订阅者', () => {
    const received: DiscussionEvent[] = [];
    const received2: DiscussionEvent[] = [];
    discussionEventBus.subscribe((evt) => {
      received.push(evt);
    });
    discussionEventBus.subscribe((evt) => {
      received2.push(evt);
    });

    const evt = makeEvent();
    discussionEventBus.publish(evt);

    expect(received).toHaveLength(1);
    expect(received[0]).toBe(evt);
    expect(received2).toHaveLength(1);
    expect(received2[0]).toBe(evt);
  });

  it('unsubscribe 退订后不再收到事件', () => {
    const received: DiscussionEvent[] = [];
    const unsubscribe = discussionEventBus.subscribe((evt) => {
      received.push(evt);
    });

    discussionEventBus.publish(makeEvent());
    unsubscribe();
    discussionEventBus.publish(makeEvent());

    expect(received).toHaveLength(1);
  });

  it('单监听器抛错不影响其他监听器', () => {
    const received: DiscussionEvent[] = [];
    discussionEventBus.subscribe(() => {
      throw new Error('监听器异常');
    });
    discussionEventBus.subscribe((evt) => {
      received.push(evt);
    });

    expect(() => discussionEventBus.publish(makeEvent())).not.toThrow();
    expect(received).toHaveLength(1);
  });

  it('无订阅 publish 不抛错', () => {
    expect(() => discussionEventBus.publish(makeEvent())).not.toThrow();
  });

  it('重复退订安全（幂等）', () => {
    const unsubscribe = discussionEventBus.subscribe(() => undefined);
    unsubscribe();
    expect(() => unsubscribe()).not.toThrow();
  });
});
