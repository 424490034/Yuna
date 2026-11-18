import type { Aria2NotificationCategory } from '../../aria2/types/monitor';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../../aria2/notice/aria2NotificationPolicy';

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
    id: mockLedger.size + 1,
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

jest.mock('../../aria2/storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => mockStore,
  closeAria2HistoryStore: jest.fn(),
}));

jest.mock('../../aria2/storage/Aria2TorrentStore', () => ({
  getAria2TorrentStore: () => ({ has: () => false }),
}));

jest.mock('../../logger', () => ({
  aria2Logger: { warn: jest.fn(), info: jest.fn() },
}));

jest.mock('../../ElectronNotification', () => ({
  winNotification: jest.fn(),
}));

jest.mock('../../nodeServer/utils/ipcBroadcast', () => ({
  broadcastToAllWindows: jest.fn(),
}));

jest.mock('../../nodeServer/mainWindow', () => ({
  __esModule: true,
  default: { mainWindow: null },
}));

jest.mock('../../aria2/utils/index', () => ({
  showItemInFolder: jest.fn(),
}));

jest.mock('../../aria2/utils/taskSamples', () => ({
  appendTaskSample: jest.fn(),
}));

import { winNotification } from '../../ElectronNotification';
import { broadcastToAllWindows } from '../../nodeServer/utils/ipcBroadcast';
import { Aria2Monitor } from '../../aria2/monitor/Aria2Monitor';
import { emitDownloadPluginNotification } from '../notifyHub';
import {
  bindDownloadPluginNotifications,
  disposeDownloadPluginNotifications,
} from '../notifyRouting';

/** 系统通知桩 */
const winNotificationMock = winNotification as jest.Mock;
/** 监控事件广播桩 */
const broadcastMock = broadcastToAllWindows as jest.Mock;

/** 读取广播事件类型序列 */
const readBroadcastTypes = (): Array<string | undefined> =>
  broadcastMock.mock.calls.map(
    (call) => (call[2] as { type?: string } | undefined)?.type,
  );

describe('download plugin notification routing', () => {
  beforeEach(() => {
    disposeDownloadPluginNotifications();
    mockLedger.clear();
    mockInsertNotification.mockClear();
    winNotificationMock.mockClear();
    broadcastMock.mockClear();
    Aria2Monitor.setNotificationPreferences({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
    });
  });

  afterEach(() => {
    disposeDownloadPluginNotifications();
  });

  it('notifyHub 事件写入站内通知并广播通知事件', () => {
    bindDownloadPluginNotifications();

    emitDownloadPluginNotification('demo.plugin', {
      title: '插件提示',
      body: '插件处理完成',
      level: 'warning',
    });

    expect(mockInsertNotification).toHaveBeenCalledTimes(1);
    expect(mockInsertNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'plugin',
        severity: 'warning',
        title: '插件提示',
        body: '插件处理完成',
      }),
    );
    const types = readBroadcastTypes();
    expect(types).toContain('plugin-notification');
    expect(types).toContain('notification-added');
    expect(types).toContain('notifications-changed');
    expect(winNotificationMock).not.toHaveBeenCalled();
  });

  it('重复注册与释放后重注册不会产生重复监听', () => {
    bindDownloadPluginNotifications();
    bindDownloadPluginNotifications();

    emitDownloadPluginNotification('demo.plugin', {
      title: '第一次',
      body: '内容',
    });
    expect(mockInsertNotification).toHaveBeenCalledTimes(1);
    expect(
      readBroadcastTypes().filter((type) => type === 'plugin-notification'),
    ).toHaveLength(1);

    disposeDownloadPluginNotifications();
    emitDownloadPluginNotification('demo.plugin', {
      title: '第二次',
      body: '内容',
    });
    expect(mockInsertNotification).toHaveBeenCalledTimes(1);

    bindDownloadPluginNotifications();
    emitDownloadPluginNotification('demo.plugin', {
      title: '第三次',
      body: '内容',
    });
    expect(mockInsertNotification).toHaveBeenCalledTimes(2);
  });
});
