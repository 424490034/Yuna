import type { Aria2NotificationRecord } from '../../types/monitor';
import { Aria2SystemNotificationAggregator } from '../aria2SystemNotificationAggregator';

/** 构造通知记录 */
const makeRecord = (
  id: number,
  overrides: Partial<Aria2NotificationRecord> = {},
): Aria2NotificationRecord => ({
  id,
  sourceKey: `task:g${id}:task-add`,
  category: 'task-add',
  severity: 'info',
  title: `已接收下载：${id}.bin`,
  body: '',
  gid: `g${id}`,
  isRead: false,
  createTime: id,
  ...overrides,
});

describe('Aria2SystemNotificationAggregator', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('窗口内合并为一次投递', () => {
    const emit = jest.fn();
    const aggregator = new Aria2SystemNotificationAggregator(emit);

    aggregator.push(makeRecord(1));
    aggregator.push(makeRecord(2));

    expect(emit).not.toHaveBeenCalled();
    jest.advanceTimersByTime(2000);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toHaveLength(2);
  });

  it('flush 立即投递并清空待发送', () => {
    const emit = jest.fn();
    const aggregator = new Aria2SystemNotificationAggregator(emit);

    aggregator.push(makeRecord(1));
    aggregator.flush();
    aggregator.flush();

    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('stop 后丢弃未投递记录', () => {
    const emit = jest.fn();
    const aggregator = new Aria2SystemNotificationAggregator(emit);

    aggregator.push(makeRecord(1));
    aggregator.stop();
    jest.advanceTimersByTime(2000);

    expect(emit).not.toHaveBeenCalled();
  });
});
