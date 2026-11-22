/**
 * @jest-environment node
 */
import {
  DEFAULT_NOTICE_POLICY,
  type NoticePolicy,
} from '../notice/policy';
import { isWithinSilentHours } from '../notice/preferences';
import {
  NoticeSink,
  type NoticeEmitInput,
} from '../notice/noticeSink';
import type {
  NotificationInsertInput,
  NotificationRecord,
} from '../history/types';

/**
 * 构造指定本地时间的 Date
 * @param hour 小时
 * @param minute 分钟
 * @returns 日期
 */
const at = (hour: number, minute = 0): Date =>
  new Date(2024, 0, 1, hour, minute, 0, 0);

/** 静默输入 */
const createInput = (createTime: number): NoticeEmitInput => ({
  sourceKey: 'task:demo:task-complete',
  category: 'task-complete',
  severity: 'info',
  title: '完成',
  body: 'demo',
  gid: 'demo',
  createTime,
});

/**
 * 构造通知策略
 * @param overrides 覆盖字段
 * @returns 通知策略
 */
const policy = (overrides: Partial<NoticePolicy> = {}): NoticePolicy => ({
  ...DEFAULT_NOTICE_POLICY,
  silentHours: { ...DEFAULT_NOTICE_POLICY.silentHours },
  unreadPolicy: { ...DEFAULT_NOTICE_POLICY.unreadPolicy },
  ...overrides,
});

describe('silent hours window', () => {
  const crossing = { enabled: true, start: '22:00', end: '07:00' };

  it('支持跨越午夜的静默时段', () => {
    expect(isWithinSilentHours(crossing, at(23, 30))).toBe(true);
    expect(isWithinSilentHours(crossing, at(0, 0))).toBe(true);
    expect(isWithinSilentHours(crossing, at(6, 59))).toBe(true);
    expect(isWithinSilentHours(crossing, at(7, 0))).toBe(false);
    expect(isWithinSilentHours(crossing, at(12, 0))).toBe(false);
    expect(isWithinSilentHours(crossing, at(21, 59))).toBe(false);
    expect(isWithinSilentHours(crossing, at(22, 0))).toBe(true);
  });

  it('同日静默时段为左闭右开', () => {
    const sameDay = { enabled: true, start: '09:00', end: '17:00' };
    expect(isWithinSilentHours(sameDay, at(9, 0))).toBe(true);
    expect(isWithinSilentHours(sameDay, at(16, 59))).toBe(true);
    expect(isWithinSilentHours(sameDay, at(17, 0))).toBe(false);
    expect(isWithinSilentHours(sameDay, at(8, 59))).toBe(false);
  });

  it('关闭、起止相同或非法时间不静默', () => {
    expect(
      isWithinSilentHours(
        { enabled: false, start: '22:00', end: '07:00' },
        at(23),
      ),
    ).toBe(false);
    expect(
      isWithinSilentHours(
        { enabled: true, start: '22:00', end: '22:00' },
        at(23),
      ),
    ).toBe(false);
    expect(
      isWithinSilentHours(
        { enabled: true, start: '25:00', end: '07:00' },
        at(23),
      ),
    ).toBe(false);
  });
});

describe('notice sink unread policy', () => {
  /** 记录写入输入 */
  const insertNotification = jest.fn(
    (input: NotificationInsertInput): NotificationRecord => ({
      id: 1,
      sourceKey: input.sourceKey,
      category: input.category,
      severity: input.severity,
      title: input.title,
      body: input.body,
      gid: input.gid,
      isRead: Boolean(input.isRead),
      silent: input.silent,
      createTime: input.createTime,
    }),
  );

  beforeEach(() => {
    insertNotification.mockClear();
  });

  it('静默窗口标记静默但保留未读记录', () => {
    const sink = new NoticeSink(
      { insertNotification },
      policy({
        silentHours: { enabled: true, start: '22:00', end: '07:00' },
      }),
      () => undefined,
    );
    const record = sink.emit(createInput(at(23, 30).getTime()));
    expect(record?.silent).toBe(true);
    expect(record?.isRead).toBe(false);
    expect(insertNotification).toHaveBeenCalledWith(
      expect.objectContaining({ silent: true, isRead: false }),
    );
    sink.emit(createInput(at(12).getTime()));
    expect(insertNotification).toHaveBeenLastCalledWith(
      expect.objectContaining({ silent: false, isRead: false }),
    );
  });

  it('未读策略控制默认已读与静默未读', () => {
    const readByDefault = new NoticeSink(
      { insertNotification },
      policy({ unreadPolicy: { byDefault: false, silentUnread: true } }),
      () => undefined,
    );
    expect(readByDefault.emit(createInput(at(12).getTime()))?.isRead).toBe(true);

    const silentRead = new NoticeSink(
      { insertNotification },
      policy({
        silent: true,
        unreadPolicy: { byDefault: true, silentUnread: false },
      }),
      () => undefined,
    );
    const record = silentRead.emit(createInput(at(12).getTime()));
    expect(record?.silent).toBe(true);
    expect(record?.isRead).toBe(true);
  });

  it('分类关闭时不写入历史且不受静默时段影响', () => {
    const sink = new NoticeSink(
      { insertNotification },
      policy({
        taskComplete: false,
        silentHours: { enabled: true, start: '22:00', end: '07:00' },
      }),
      () => undefined,
    );
    expect(sink.emit(createInput(at(23).getTime()))).toBeNull();
    expect(insertNotification).not.toHaveBeenCalled();
  });
});
