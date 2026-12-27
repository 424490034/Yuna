// info 下载中心任务来源替换事件测试

import {
  notifyTaskSourceReplacement,
  subscribeTaskSourceReplacement,
  type TaskSourceReplacementEvent,
} from '../taskSourceEvents';

describe('taskSourceEvents', () => {
  it('通知监听方并在退订后停止接收', () => {
    const events: TaskSourceReplacementEvent[] = [];
    const unsubscribe = subscribeTaskSourceReplacement((event) =>
      events.push(event),
    );
    const event: TaskSourceReplacementEvent = {
      previousGid: 'old',
      nextGid: 'new',
      source: 'app.update',
    };
    notifyTaskSourceReplacement(event);
    unsubscribe();
    notifyTaskSourceReplacement({
      ...event,
      previousGid: 'new',
      nextGid: 'newer',
    });
    expect(events).toEqual([event]);
  });

  it('单个监听方异常不影响其他监听方', () => {
    const received: string[] = [];
    const unsubscribeBroken = subscribeTaskSourceReplacement(() => {
      throw new Error('listener failed');
    });
    const unsubscribeValid = subscribeTaskSourceReplacement((event) =>
      received.push(event.nextGid),
    );
    try {
      notifyTaskSourceReplacement({
        previousGid: 'old',
        nextGid: 'new',
        source: 'app.update',
      });
    } finally {
      unsubscribeBroken();
      unsubscribeValid();
    }
    expect(received).toEqual(['new']);
  });
});
