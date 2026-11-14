import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_COLUMNS } from '../../utils';
import { DownloadsToolbar } from '../DownloadsToolbar';
import type { CompletionShutdownState } from '../StatusBar/types';

/** 关机状态桩（延迟到渲染时读取，避免 mock 工厂提前求值） */
const shutdownMock = {
  toggle: jest.fn<Promise<string | null>, []>(async () => null),
  value: {
    state: null as CompletionShutdownState | null,
    pending: false,
    active: false,
    available: true,
    description: '全部下载完成后自动关机',
    toggle: jest.fn<Promise<string | null>, []>(async () => null),
  },
};

/** 消息桩 */
const messageMock = {
  success: jest.fn(),
  error: jest.fn(),
  warning: jest.fn(),
  info: jest.fn(),
};

jest.mock('../StatusBar/useCompletionShutdown', () => ({
  useCompletionShutdown: () => shutdownMock.value,
}));

jest.mock('../../../../../../hooks/useMessage', () => ({
  useMessage: () => messageMock,
}));

/** 关机状态构造 */
const offState: CompletionShutdownState = {
  supported: true,
  phase: 'off',
  deadline: null,
  error: null,
  message: null,
};

/**
 * 重置光标关机的桩状态
 * @param patch 状态补丁
 */
const setShutdownState = (
  patch: Partial<typeof shutdownMock.value>,
): void => {
  shutdownMock.value = {
    state: offState,
    pending: false,
    active: false,
    available: true,
    description: '全部下载完成后自动关机',
    toggle: shutdownMock.toggle,
    ...patch,
  };
};

/**
 * 渲染工具栏
 * @returns 渲染结果
 */
const renderToolbar = () =>
  render(
    <DownloadsToolbar
      search=""
      onChangeSearch={jest.fn()}
      typeFilter="all"
      typeCounts={{ all: 0, http: 0, ftp: 0, bt: 0, magnet: 0, metalink: 0 }}
      onChangeTypeFilter={jest.fn()}
      onPauseAll={jest.fn()}
      onResumeAll={jest.fn()}
      onPurge={jest.fn()}
      columns={DEFAULT_COLUMNS.map((column) => ({ ...column }))}
      onToggleColumn={jest.fn()}
      onResetColumns={jest.fn()}
      sortColumn="createdAt"
      onSort={jest.fn()}
      inspectorEnabled
      inspectorVisible={false}
      onToggleInspector={jest.fn()}
    />,
  );

describe('DownloadsToolbar 完成后关机菜单', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('启用完成后关机并请求后端开关', async () => {
    setShutdownState({});
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    fireEvent.click(await screen.findByText('完成后关机'));

    expect(shutdownMock.toggle).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(messageMock.success).toHaveBeenCalledWith('已启用完成后关机'),
    );
  });

  it('激活时展示取消文案并支持取消倒计时', async () => {
    setShutdownState({
      active: true,
      state: {
        ...offState,
        phase: 'countdown',
        deadline: Date.now() + 30_000,
      },
      description: '将在 30 秒后关机，可随时取消',
    });
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    expect(
      await screen.findByText('将在 30 秒后关机，可随时取消'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('取消完成后关机'));

    expect(shutdownMock.toggle).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(messageMock.success).toHaveBeenCalledWith('已取消完成后关机'),
    );
  });

  it('失败时弹出错误原因', async () => {
    shutdownMock.toggle.mockResolvedValueOnce('关机失败：permission denied');
    setShutdownState({});
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    fireEvent.click(await screen.findByText('完成后关机'));

    await waitFor(() =>
      expect(messageMock.error).toHaveBeenCalledWith(
        '关机失败：permission denied',
      ),
    );
  });

  it('平台不支持时禁用开关并展示原因', async () => {
    setShutdownState({
      available: false,
      state: { ...offState, supported: false },
      description: '当前系统不支持自动关机',
    });
    renderToolbar();

    fireEvent.click(screen.getByRole('button', { name: '更多' }));
    const item = await screen.findByText('完成后关机');
    expect(item.closest('li')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('当前系统不支持自动关机')).toBeInTheDocument();
  });
});
