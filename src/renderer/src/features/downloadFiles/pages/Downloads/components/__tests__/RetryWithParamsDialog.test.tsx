import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RetryWithParamsDialog } from '../RetryWithParamsDialog';
import { setCurrentLocale } from '../../../../i18n';
import type { TaskRequestPrefill } from '../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../types';

/** 构造任务视图 */
const createTask = (id: string, name: string): DownloadTaskView => ({
  id,
  name,
  type: 'http',
  status: 'error',
  tone: 'error',
  statusText: '已失败',
  totalBytes: 0,
  completedBytes: 0,
  downloadSpeed: 0,
  uploadSpeed: 0,
  connections: 0,
  etaSeconds: null,
  dir: '/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [`https://example.com/${id}.bin`],
  isSeeding: false,
});

/** 构造预填数据 */
const createPrefill = (gid: string): TaskRequestPrefill => ({
  url: `https://example.com/${gid}.bin`,
  dir: '/downloads',
  filename: `${gid}.bin`,
  split: 4,
  header: [],
  proxy: null,
  userAgent: null,
  referer: null,
});

/** 创建预填加载函数 */
const createLoadPrefill = () =>
  jest.fn((gid: string) => Promise.resolve(createPrefill(gid)));

describe('RetryWithParamsDialog', () => {
  beforeEach(() => {
    setCurrentLocale('zh-CN');
  });

  it('打开时加载预填参数并展示任务进度', async () => {
    const loadPrefill = createLoadPrefill();

    render(
      <RetryWithParamsDialog
        open
        tasks={[createTask('gid-1', 'A'), createTask('gid-2', 'B')]}
        loadPrefill={loadPrefill}
        retry={jest.fn()}
        onRetried={jest.fn()}
        onClose={jest.fn()}
      />,
    );

    expect(screen.getByText('任务 1/2：A')).toBeInTheDocument();
    expect(
      await screen.findByDisplayValue('https://example.com/gid-1.bin'),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue('/downloads')).toBeInTheDocument();
  });

  it('跳过当前任务后加载下一条且不执行重试', async () => {
    const loadPrefill = createLoadPrefill();
    const retry = jest.fn();

    render(
      <RetryWithParamsDialog
        open
        tasks={[createTask('gid-1', 'A'), createTask('gid-2', 'B')]}
        loadPrefill={loadPrefill}
        retry={retry}
        onRetried={jest.fn()}
        onClose={jest.fn()}
      />,
    );

    await screen.findByDisplayValue('https://example.com/gid-1.bin');
    fireEvent.click(screen.getByRole('button', { name: '跳过' }));

    expect(await screen.findByText('任务 2/2：B')).toBeInTheDocument();
    expect(loadPrefill).toHaveBeenLastCalledWith('gid-2');
    expect(retry).not.toHaveBeenCalled();
  });

  it('应用当前参数并重试后完成关闭并刷新', async () => {
    const loadPrefill = createLoadPrefill();
    const retry = jest.fn().mockResolvedValue(undefined);
    const onRetried = jest.fn();
    const onClose = jest.fn();

    render(
      <RetryWithParamsDialog
        open
        tasks={[createTask('gid-1', 'A')]}
        loadPrefill={loadPrefill}
        retry={retry}
        onRetried={onRetried}
        onClose={onClose}
      />,
    );

    await screen.findByDisplayValue('https://example.com/gid-1.bin');
    fireEvent.click(screen.getByRole('button', { name: '应用并重试' }));

    await waitFor(() => {
      expect(retry).toHaveBeenCalledWith(
        'gid-1',
        expect.objectContaining({
          uris: ['https://example.com/gid-1.bin'],
          dir: '/downloads',
          out: 'gid-1.bin',
          split: 4,
        }),
      );
    });
    await waitFor(() => {
      expect(onRetried).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('应用到剩余时逐条执行并汇总结果', async () => {
    const loadPrefill = createLoadPrefill();
    const retry = jest.fn().mockResolvedValue(undefined);
    const onRetried = jest.fn();
    const onClose = jest.fn();

    render(
      <RetryWithParamsDialog
        open
        tasks={[createTask('gid-1', 'A'), createTask('gid-2', 'B')]}
        loadPrefill={loadPrefill}
        retry={retry}
        onRetried={onRetried}
        onClose={onClose}
      />,
    );

    await screen.findByDisplayValue('https://example.com/gid-1.bin');
    fireEvent.click(screen.getByRole('button', { name: '应用到剩余' }));

    await waitFor(() => {
      expect(retry).toHaveBeenCalledTimes(2);
    });
    expect(retry).toHaveBeenNthCalledWith(
      1,
      'gid-1',
      expect.objectContaining({
        uris: ['https://example.com/gid-1.bin'],
      }),
    );
    expect(retry).toHaveBeenNthCalledWith(
      2,
      'gid-2',
      expect.objectContaining({
        uris: ['https://example.com/gid-2.bin'],
      }),
    );
    await waitFor(() => {
      expect(onRetried).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('单条失败时停留当前任务并显示错误', async () => {
    const loadPrefill = createLoadPrefill();
    const retry = jest.fn().mockRejectedValue(new Error('boom'));
    const onClose = jest.fn();

    render(
      <RetryWithParamsDialog
        open
        tasks={[createTask('gid-1', 'A'), createTask('gid-2', 'B')]}
        loadPrefill={loadPrefill}
        retry={retry}
        onRetried={jest.fn()}
        onClose={onClose}
      />,
    );

    await screen.findByDisplayValue('https://example.com/gid-1.bin');
    fireEvent.click(screen.getByRole('button', { name: '应用并重试' }));

    expect(await screen.findByText('boom')).toBeInTheDocument();
    expect(screen.getByText('任务 1/2：A')).toBeInTheDocument();
    expect(loadPrefill).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('取消时不执行未处理任务', async () => {
    const loadPrefill = createLoadPrefill();
    const retry = jest.fn();
    const onClose = jest.fn();

    render(
      <RetryWithParamsDialog
        open
        tasks={[createTask('gid-1', 'A')]}
        loadPrefill={loadPrefill}
        retry={retry}
        onRetried={jest.fn()}
        onClose={onClose}
      />,
    );

    await screen.findByDisplayValue('https://example.com/gid-1.bin');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    expect(retry).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
