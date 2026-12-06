import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
const mockRefetchNotifications = jest.fn(async () => undefined);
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

jest.mock('../../../../../apis/aria2/downloader', () => ({
  useQueryNotifications: () => [
    mockNotificationsState,
    mockRefetchNotifications,
  ],
  useMarkNotificationRead: () => [{}, jest.fn()],
  useMarkAllNotificationsRead: () => [{}, jest.fn()],
  useRemoveNotification: () => [{}, jest.fn()],
  useClearNotifications: () => [{}, mockClearNotifications],
}));

jest.mock('../../../../../apis/aria2/query', () => ({
  useGetActiveTaskList: () => [{ loading: false, data: [] }],
  useGetWaitingTaskList: () => [{ loading: false, data: [] }],
  useGetStoppedTaskList: () => [{ loading: false, data: [] }],
}));

jest.mock('../../../../../apis/aria2/config', () => ({
  useGetEngineStatus: () => [{ loading: false, data: { rpcReady: false } }],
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

/** 通知样例 */
const mockNotification: Aria2NotificationRecord = {
  id: 1,
  sourceKey: 'task:g1',
  category: 'task-complete',
  severity: 'info',
  title: '下载完成',
  body: '文件已保存',
  gid: 'g1',
  isRead: false,
  createTime: Date.now(),
};

describe('NotificationsPage 加载失败态', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNotificationsState.loading = false;
    mockNotificationsState.error = null;
    mockNotificationsState.data = { list: [], unread: 0 };
    mockRefetchNotifications.mockResolvedValue(undefined);
  });

  it('初始加载失败时显示错误文案与重试按钮', () => {
    mockNotificationsState.data = undefined;
    mockNotificationsState.error = { code: 'E_RPC', message: 'rpc unavailable' };

    render(<NotificationsPage />);

    expect(
      screen.getByText(t('Failed to load notifications')),
    ).toBeInTheDocument();
    expect(screen.getByText('rpc unavailable')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: t('Retry') }),
    ).toBeInTheDocument();
    expect(screen.queryByText(t('No notifications'))).not.toBeInTheDocument();
  });

  it('重试成功后恢复通知列表', async () => {
    mockNotificationsState.data = undefined;
    mockNotificationsState.error = { code: 'E_RPC', message: 'rpc unavailable' };
    mockRefetchNotifications.mockImplementation(async () => {
      mockNotificationsState.error = null;
      mockNotificationsState.data = { list: [mockNotification], unread: 1 };
      return undefined;
    });

    render(<NotificationsPage />);
    fireEvent.click(screen.getByRole('button', { name: t('Retry') }));

    expect(await screen.findByText('下载完成')).toBeInTheDocument();
    expect(
      screen.queryByText(t('Failed to load notifications')),
    ).not.toBeInTheDocument();
    expect(mockRefetchNotifications).toHaveBeenCalledWith({
      data: { limit: 100, onlyUnread: false },
    });
  });

  it('已有数据时失败保留列表并显示刷新错误横幅', () => {
    mockNotificationsState.data = { list: [mockNotification], unread: 1 };
    mockNotificationsState.error = {
      code: 'E_RPC',
      message: 'refresh failed',
    };

    render(<NotificationsPage />);

    expect(screen.getByText('下载完成')).toBeInTheDocument();
    expect(
      screen.getByText(t('Failed to refresh notifications')),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(t('Failed to load notifications')),
    ).not.toBeInTheDocument();
  });

  it('请求成功且无数据时显示空态', () => {
    render(<NotificationsPage />);

    expect(screen.getByText(t('No notifications'))).toBeInTheDocument();
    expect(
      screen.queryByText(t('Failed to load notifications')),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('Retry') })).toBeNull();
  });

  it('重试期间禁用按钮防止重复点击', async () => {
    mockNotificationsState.data = undefined;
    mockNotificationsState.error = { code: 'E_RPC', message: 'rpc unavailable' };
    let resolveRefetch: (() => void) | undefined;
    mockRefetchNotifications.mockImplementation(
      () =>
        new Promise<undefined>((resolve) => {
          resolveRefetch = () => resolve(undefined);
        }),
    );

    render(<NotificationsPage />);
    fireEvent.click(screen.getByRole('button', { name: t('Retry') }));

    const retryButton = screen.getByRole('button', { name: t('Retry') });
    await waitFor(() => {
      expect(retryButton).toBeDisabled();
    });

    resolveRefetch?.();
    await waitFor(() => {
      expect(mockRefetchNotifications).toHaveBeenCalledTimes(1);
    });
  });
});

describe('NotificationsPage 清空确认', () => {
  /** 清空确认说明 */
  const clearConfirmContent = t(
    'Clear all {0} notifications? This cannot be undone.',
    { '0': 1 },
  );

  beforeEach(() => {
    jest.clearAllMocks();
    mockNotificationsState.loading = false;
    mockNotificationsState.error = null;
    mockNotificationsState.data = { list: [mockNotification], unread: 1 };
    mockRefetchNotifications.mockResolvedValue(undefined);
    mockClearNotifications.mockResolvedValue({ data: { cleared: true } });
  });

  it('取消清空不调用接口并关闭确认框', async () => {
    render(<NotificationsPage />);
    fireEvent.click(
      screen.getByRole('button', { name: t('Clear notifications') }),
    );
    expect(screen.getByText(clearConfirmContent)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }));

    expect(mockClearNotifications).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('确认后请求期间保持弹窗与 loading 且只调用一次', async () => {
    let resolveClear:
      | ((value: { data: { cleared: boolean } }) => void)
      | undefined;
    mockClearNotifications.mockImplementation(
      () =>
        new Promise<{ data: { cleared: boolean } }>((resolve) => {
          resolveClear = resolve;
        }),
    );

    render(<NotificationsPage />);
    fireEvent.click(
      screen.getByRole('button', { name: t('Clear notifications') }),
    );
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    await waitFor(() => {
      expect(mockClearNotifications).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(clearConfirmContent)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /确\s*定/ })).toHaveClass(
      'ant-btn-loading',
    );
    expect(screen.getByRole('button', { name: /取\s*消/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));
    expect(mockClearNotifications).toHaveBeenCalledTimes(1);

    resolveClear?.({ data: { cleared: true } });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(mockMessage.success).toHaveBeenCalledWith(
      t('Notifications cleared'),
    );
  });

  it('清空失败后保留确认框并展示错误', async () => {
    mockClearNotifications.mockRejectedValue(new Error('清空失败'));

    render(<NotificationsPage />);
    fireEvent.click(
      screen.getByRole('button', { name: t('Clear notifications') }),
    );
    fireEvent.click(screen.getByRole('button', { name: /确\s*定/ }));

    await waitFor(() => {
      expect(mockMessage.error).toHaveBeenCalledWith('清空失败');
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText(`${clearConfirmContent} 清空失败`),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /确\s*定/ })).not.toHaveClass(
      'ant-btn-loading',
    );
  });
});
