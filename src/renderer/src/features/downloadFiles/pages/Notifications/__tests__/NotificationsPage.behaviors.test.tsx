import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Aria2NotificationRecord } from '../../../../../../../main/utils/aria2/types/monitor';
import { t } from '../../../i18n';
import { NotificationsPage } from '../index';

/** 通知查询结果 */
const mockNotificationsState: {
  loading: boolean;
  data?: { list: Aria2NotificationRecord[]; unread: number };
  error: { code: string; message: string } | null;
} = {
  loading: false,
  data: { list: [], unread: 0 },
  error: null,
};

/** 通知刷新 mock */
const mockRefetch = jest.fn(async () => undefined);
/** 单条已读 mock */
const mockMarkRead = jest.fn();
/** 全部已读 mock */
const mockMarkAllRead = jest.fn();
/** 删除通知 mock */
const mockRemoveNotification = jest.fn();
/** 清空通知 mock */
const mockClearNotifications = jest.fn();
/** 导航 mock */
const mockNavigate = jest.fn();
/** 任务聚焦 mock */
const mockSetFocusTaskId = jest.fn();
/** 消息 mock */
const mockMessage = {
  success: jest.fn(),
  error: jest.fn(),
  warning: jest.fn(),
};
/** 引擎 RPC 是否就绪 */
let mockRpcReady = true;
/** 活动任务快照 */
let mockActiveTasks: { gid: string; status: string }[] = [];
/** IPC 监听回调 */
let capturedListener: ((...args: unknown[]) => void) | undefined;
/** IPC 订阅 mock */
const mockOn = jest.fn(
  (_channel: string, listener: (...args: unknown[]) => void) => {
    capturedListener = listener;
    return () => {
      capturedListener = undefined;
    };
  },
);

jest.mock('../../../../../apis/aria2/downloader', () => ({
  useQueryNotifications: () => [mockNotificationsState, mockRefetch],
  useMarkNotificationRead: () => [{}, mockMarkRead],
  useMarkAllNotificationsRead: () => [{}, mockMarkAllRead],
  useRemoveNotification: () => [{}, mockRemoveNotification],
  useClearNotifications: () => [{}, mockClearNotifications],
}));

jest.mock('../../../../../apis/aria2/query', () => ({
  useGetActiveTaskList: () => [{ loading: false, data: mockActiveTasks }],
  useGetWaitingTaskList: () => [{ loading: false, data: [] }],
  useGetStoppedTaskList: () => [{ loading: false, data: [] }],
}));

jest.mock('../../../../../apis/aria2/config', () => ({
  useGetEngineStatus: () => [
    { loading: false, data: { rpcReady: mockRpcReady } },
  ],
}));

jest.mock('../../../providers/useDownloadCenterNav', () => ({
  useDownloadCenterNav: () => ({
    navigate: mockNavigate,
    setFocusTaskId: mockSetFocusTaskId,
    setFocusGroupId: jest.fn(),
  }),
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => mockMessage,
}));

/**
 * 构造通知样例
 * @param overrides 覆盖字段
 * @returns 通知记录
 */
const createNotification = (
  overrides: Partial<Aria2NotificationRecord> = {},
): Aria2NotificationRecord => ({
  id: 1,
  sourceKey: 'task:g1',
  category: 'task-complete',
  severity: 'info',
  title: '下载完成',
  body: '文件已保存',
  gid: 'g1',
  isRead: false,
  createTime: Date.now(),
  ...overrides,
});

describe('NotificationsPage 交互行为', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNotificationsState.loading = false;
    mockNotificationsState.error = null;
    mockNotificationsState.data = {
      list: [createNotification()],
      unread: 1,
    };
    mockRefetch.mockResolvedValue(undefined);
    mockMarkRead.mockResolvedValue(undefined);
    mockRemoveNotification.mockResolvedValue(undefined);
    mockRpcReady = true;
    mockActiveTasks = [{ gid: 'g1', status: 'active' }];
    capturedListener = undefined;
    window.electron = {
      ipcRenderer: { on: mockOn },
    } as unknown as typeof window.electron;
  });

  afterEach(() => {
    window.electron = undefined;
  });

  it('切换仅未读后按新筛选刷新并更新按钮文案', async () => {
    render(<NotificationsPage />);
    fireEvent.click(screen.getByRole('button', { name: t('Unread only') }));

    await waitFor(() => {
      expect(mockRefetch).toHaveBeenCalledWith({
        data: { limit: 100, onlyUnread: true },
      });
    });
    expect(
      screen.getByRole('button', { name: t('Show all') }),
    ).toBeInTheDocument();
  });

  it('删除单条通知后刷新列表', async () => {
    render(<NotificationsPage />);
    fireEvent.click(
      screen.getByRole('button', { name: t('Delete notification') }),
    );

    await waitFor(() => {
      expect(mockRemoveNotification).toHaveBeenCalledWith({
        data: { id: 1 },
      });
    });
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('打开未读通知时标记已读并定位任务', async () => {
    render(<NotificationsPage />);
    fireEvent.click(screen.getByRole('button', { name: '下载完成' }));

    await waitFor(() => {
      expect(mockMarkRead).toHaveBeenCalledWith({ data: { id: 1 } });
    });
    expect(mockSetFocusTaskId).toHaveBeenCalledWith('g1');
    expect(mockNavigate).toHaveBeenCalledWith('downloads');
  });

  it('任务缺失时提示且不跳转', async () => {
    mockActiveTasks = [];
    render(<NotificationsPage />);

    expect(screen.getByText(t('Task removed'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '下载完成' }));

    await waitFor(() => {
      expect(mockMessage.warning).toHaveBeenCalledWith(
        t('The task was removed and cannot be located'),
      );
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('收到通知变更事件后刷新列表', async () => {
    render(<NotificationsPage />);
    const initialCalls = mockRefetch.mock.calls.length;

    act(() => {
      capturedListener?.({ type: 'notification-added' });
    });
    await waitFor(() => {
      expect(mockRefetch).toHaveBeenCalledTimes(initialCalls + 1);
    });

    act(() => {
      capturedListener?.({ type: 'engine-status' });
    });
    expect(mockRefetch).toHaveBeenCalledTimes(initialCalls + 1);
  });

  it('按相对时间展示通知时间', () => {
    mockNotificationsState.data = {
      list: [createNotification({ createTime: Date.now() - 2 * 60 * 60 * 1000 })],
      unread: 1,
    };

    render(<NotificationsPage />);

    expect(
      screen.getByText(t('{0} hours ago', { '0': 2 })),
    ).toBeInTheDocument();
  });
});
