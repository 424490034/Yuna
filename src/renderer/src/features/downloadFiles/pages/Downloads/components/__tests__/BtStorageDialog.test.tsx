import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BtStorageDialog } from '../BtStorageDialog';
import type { BtStorageOperationSnapshot } from '../../../../../../../../main/utils/aria2/types/btStorage';
import type { DownloadTaskView } from '../../types';

/** 开始存储操作 */
const mockStartBtStorage = jest.fn();
/** 查询存储操作 */
const mockGetBtStorageOperation = jest.fn();
/** 取消存储操作 */
const mockCancelBtStorageOperation = jest.fn();

jest.mock('../../../../../../apis/aria2/task', () => ({
  useStartBtStorage: () => [{}, mockStartBtStorage],
  useGetBtStorageOperation: () => [{}, mockGetBtStorageOperation],
  useCancelBtStorageOperation: () => [{}, mockCancelBtStorageOperation],
}));

/** 构造任务视图 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo-folder',
  type: 'bt',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  etaSeconds: 6,
  dir: 'C:/downloads',
  createdAt: Date.now(),
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: true,
  canManageStorage: true,
  uris: ['magnet:?xt=urn:btih:demo'],
  isSeeding: false,
  ...overrides,
});

/** 构造操作快照 */
const createSnapshot = (
  overrides: Partial<BtStorageOperationSnapshot> = {},
): BtStorageOperationSnapshot => ({
  id: 'op-1',
  taskId: 'gid-1',
  mode: 'move',
  phase: 'checking',
  state: 'running',
  checkedPieces: 3,
  totalPieces: 10,
  validPieces: 3,
  movedFiles: 0,
  totalFiles: 4,
  path: '',
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

/** 渲染对话框 */
const renderDialog = (
  mode: 'move' | 'locate' | 'recheck',
  onSuccess = jest.fn(),
) => {
  const view = render(
    <BtStorageDialog
      open
      task={createTask()}
      mode={mode}
      onClose={jest.fn()}
      onSuccess={onSuccess}
    />,
  );
  return { onSuccess, unmount: view.unmount };
};

/** 刷新异步状态 */
const flushAsync = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

/** 推进轮询定时器 */
const advancePoll = async () => {
  await act(async () => {
    jest.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('BtStorageDialog', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  afterAll(() => {
    // 关闭表单渲染遗留的消息端口，避免测试进程无法退出
    const runtime = process as unknown as {
      _getActiveHandles: () => Array<{
        constructor: { name: string };
        close?: () => void;
      }>;
    };
    runtime._getActiveHandles().forEach((handle) => {
      if (
        handle.constructor.name === 'MessagePort' &&
        typeof handle.close === 'function'
      ) {
        handle.close();
      }
    });
  });

  it('提交后轮询校验、移动进度并通知刷新', async () => {
    mockStartBtStorage.mockResolvedValue({ data: { operationId: 'op-1' } });
    mockGetBtStorageOperation
      .mockResolvedValueOnce({ data: createSnapshot() })
      .mockResolvedValueOnce({
        data: createSnapshot({
          phase: 'moving',
          checkedPieces: 10,
          movedFiles: 1,
        }),
      })
      .mockResolvedValueOnce({
        data: createSnapshot({
          phase: 'completed',
          state: 'success',
          movedFiles: 4,
          path: 'C:/target/demo-folder',
        }),
      });

    const { onSuccess, unmount } = renderDialog('move');
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    await flushAsync();

    expect(mockStartBtStorage).toHaveBeenCalledWith({
      data: {
        gid: 'gid-1',
        mode: 'move',
        directory: 'C:/downloads',
        name: 'demo-folder',
        resume: true,
      },
    });
    expect(screen.getByText('已校验 3/10')).toBeInTheDocument();

    await advancePoll();
    expect(screen.getByText('已移动 1/4')).toBeInTheDocument();

    await advancePoll();
    expect(screen.getByText('C:/target/demo-folder')).toBeInTheDocument();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('运行中取消时调用取消接口并显示已取消', async () => {
    // 是否已取消
    let cancelled = false;
    mockStartBtStorage.mockResolvedValue({ data: { operationId: 'op-2' } });
    mockGetBtStorageOperation.mockImplementation(async () => ({
      data: cancelled
        ? createSnapshot({ phase: 'cancelled', state: 'cancelled' })
        : createSnapshot(),
    }));
    mockCancelBtStorageOperation.mockImplementation(async () => {
      cancelled = true;
      return { data: { cancelled: true } };
    });

    const { unmount } = renderDialog('move');
    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    await flushAsync();

    fireEvent.click(screen.getByRole('button', { name: '取消操作' }));
    await flushAsync();

    expect(mockCancelBtStorageOperation).toHaveBeenCalledWith({
      data: { operationId: 'op-2' },
    });
    expect(screen.getByText('操作已取消')).toBeInTheDocument();
    unmount();
  });

  it('重新校验不显示目录与名称字段', async () => {
    mockStartBtStorage.mockResolvedValue({ data: { operationId: 'op-3' } });
    mockGetBtStorageOperation.mockResolvedValue({
      data: createSnapshot({ phase: 'completed', state: 'success' }),
    });

    const { unmount } = renderDialog('recheck');

    expect(screen.queryByText('存储目录')).not.toBeInTheDocument();
    expect(screen.queryByText('名称')).not.toBeInTheDocument();
    expect(screen.getByText('操作完成后恢复任务')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确定' }));
    await flushAsync();

    expect(mockStartBtStorage).toHaveBeenCalledWith({
      data: {
        gid: 'gid-1',
        mode: 'recheck',
        directory: undefined,
        name: undefined,
        resume: true,
      },
    });
    unmount();
  });
});
