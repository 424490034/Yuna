import type { Aria2NotificationCategory } from '../../types/monitor';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../../notice/aria2NotificationPolicy';

/** 幂等台账（跨用例重置） */
const mockLedger = new Set<string>();

/** 通知写入输入 */
interface MockNotificationInput {
  /** 幂等键 */
  sourceKey?: string;
  /** 分类 */
  category: Aria2NotificationCategory;
  /** 级别 */
  severity: string;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 任务标识 */
  gid: string;
  /** 创建时间 */
  createTime: number;
}

/** 通知写入桩 */
const mockInsertNotification = jest.fn((input: MockNotificationInput) => {
  if (input.sourceKey) {
    if (mockLedger.has(input.sourceKey)) {
      return undefined;
    }
    mockLedger.add(input.sourceKey);
  }
  return {
    id: mockLedger.size,
    sourceKey: input.sourceKey ?? null,
    category: input.category,
    severity: input.severity,
    title: input.title,
    body: input.body,
    gid: input.gid,
    isRead: false,
    createTime: input.createTime,
  };
});

/** 存储桩 */
const mockStore = {
  insertNotification: mockInsertNotification,
  countUnread: jest.fn(() => 0),
};

jest.mock('../../storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => mockStore,
  closeAria2HistoryStore: jest.fn(),
}));

jest.mock('../../storage/Aria2TorrentStore', () => ({
  getAria2TorrentStore: () => ({ has: () => false }),
}));

jest.mock('../../../logger', () => ({
  aria2Logger: { warn: jest.fn(), info: jest.fn() },
}));

jest.mock('../../../ElectronNotification', () => {
  const winNotification = jest.fn();
  return { winNotification, tryWinNotification: winNotification };
});

jest.mock('../../../nodeServer/utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));

jest.mock('../../../nodeServer/mainWindow', () => ({
  __esModule: true,
  default: { mainWindow: null },
}));

jest.mock('../../utils/index', () => ({
  showItemInFolder: jest.fn(),
}));

jest.mock('../../utils/taskSamples', () => ({
  appendTaskSample: jest.fn(),
}));

import { winNotification } from '../../../ElectronNotification';
import { aria2Logger } from '../../../logger';
import { broadcastToAllWindows } from '../../../nodeServer/utils/ipcBroadcast';
import { Aria2Monitor } from '../Aria2Monitor';

/** 系统通知桩 */
const winNotificationMock = winNotification as jest.Mock;
/** 监控事件广播桩 */
const broadcastMock = broadcastToAllWindows as jest.Mock;
/** 告警日志桩 */
const warnMock = aria2Logger.warn as jest.Mock;

describe('Aria2Monitor 通知去重与双通道', () => {
  beforeEach(() => {
    mockLedger.clear();
    mockInsertNotification.mockClear();
    winNotificationMock.mockClear();
    warnMock.mockClear();
    Aria2Monitor.setNotificationPreferences({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
    });
  });

  it('相同任务完成事件只写入并弹窗一次', () => {
    Aria2Monitor.addNotification('task-complete', 'info', '下载完成', '', 'g1');
    Aria2Monitor.addNotification('task-complete', 'info', '下载完成', '', 'g1');

    expect(mockInsertNotification).toHaveBeenCalledTimes(2);
    expect(winNotificationMock).toHaveBeenCalledTimes(1);
    expect(mockInsertNotification.mock.calls[0][0].sourceKey).toBe(
      'task:g1:task-complete',
    );
  });

  it('系统完成开关关闭时仍写站内记录但不弹系统通知', () => {
    Aria2Monitor.setNotificationPreferences({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      notifyOnComplete: false,
    });

    Aria2Monitor.addNotification('task-complete', 'info', '下载完成', '', 'g2');

    expect(mockInsertNotification).toHaveBeenCalledTimes(1);
    expect(winNotificationMock).not.toHaveBeenCalled();
  });

  it('站内完成关闭时隐藏列表但不影响系统通知', () => {
    Aria2Monitor.setNotificationPreferences({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      notifyInAppOnComplete: false,
      notifyOnComplete: true,
    });

    expect(Aria2Monitor.getHiddenNotificationKinds()).toEqual([
      'task-complete',
    ]);

    Aria2Monitor.addNotification('task-complete', 'info', '下载完成', '', 'g3');
    expect(winNotificationMock).toHaveBeenCalledTimes(1);
  });

  it('系统通知展示抛错时不中断站内写入与事件广播', () => {
    winNotificationMock.mockImplementationOnce(() => {
      throw new Error('toast failed');
    });

    expect(() =>
      Aria2Monitor.addNotification(
        'task-complete',
        'info',
        '下载完成',
        '',
        'g-toast-error',
      ),
    ).not.toThrow();

    expect(mockInsertNotification).toHaveBeenCalledTimes(1);
    const types = broadcastMock.mock.calls.map(
      (call) => (call[2] as { type?: string } | undefined)?.type,
    );
    expect(types).toContain('notification-added');
    expect(warnMock).toHaveBeenCalledWith(
      '[Aria2-Notice] 系统通知展示失败',
      expect.any(Error),
    );
  });

  it('通知写入异常时记录日志且不中断主流程', () => {
    mockInsertNotification.mockImplementationOnce(() => {
      throw new Error('db down');
    });

    expect(() =>
      Aria2Monitor.addNotification(
        'task-complete',
        'info',
        '下载完成',
        '',
        'g-store-error',
      ),
    ).not.toThrow();

    expect(warnMock).toHaveBeenCalledWith(
      '[Aria2-Notice] 通知写入失败',
      expect.any(Error),
    );
  });

  it('读取任务添加分类时只写站内记录不弹系统通知', () => {
    Aria2Monitor.addNotification(
      'task-add',
      'info',
      '已添加任务',
      '',
      'g-task-add',
    );

    expect(mockInsertNotification).toHaveBeenCalledTimes(1);
    expect(winNotificationMock).not.toHaveBeenCalled();
  });

  it('插件通知写入站内记录并广播通知事件', () => {    Aria2Monitor.addPluginNotification('demo.plugin', {
      title: '插件提示',
      body: '插件处理完成',
      level: 'warning',
    });

    expect(mockInsertNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'plugin',
        severity: 'warning',
        title: '插件提示',
        body: '插件处理完成',
        gid: '',
      }),
    );
    const types = broadcastMock.mock.calls.map(
      (call) => (call[2] as { type?: string } | undefined)?.type,
    );
    expect(types).toContain('notification-added');
    expect(types).toContain('notifications-changed');
    expect(winNotificationMock).not.toHaveBeenCalled();
  });

  it.each(['info', 'warning', 'error'] as const)(
    '插件通知级别 %s 直接映射为站内级别',
    (level) => {
      Aria2Monitor.addPluginNotification('demo.plugin', {
        title: '插件提示',
        body: '插件处理完成',
        level,
      });

      expect(mockInsertNotification).toHaveBeenCalledWith(
        expect.objectContaining({ severity: level }),
      );
    },
  );
});
