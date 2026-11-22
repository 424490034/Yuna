import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RemoveTasksDialog } from '../RemoveTasksDialog';
import { setCurrentLocale } from '../../../../i18n';
import type { DownloadTaskView } from '../../types';

/** 构造任务视图 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'http',
  status: 'complete',
  tone: 'completed',
  statusText: '已完成',
  totalBytes: 4096,
  completedBytes: 1024,
  downloadSpeed: 0,
  uploadSpeed: 0,
  connections: 0,
  etaSeconds: null,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: ['https://example.com/demo.zip'],
  isSeeding: false,
  ...overrides,
});

describe('RemoveTasksDialog', () => {
  beforeEach(() => {
    setCurrentLocale('zh-CN');
  });

  it('默认不删除本地文件', () => {
    const onConfirm = jest.fn();

    render(
      <RemoveTasksDialog
        open
        tasks={[createTask()]}
        onConfirm={onConfirm}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(
      screen.getByText('仅移除任务记录，不删除本地文件。'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '移除任务' }));

    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it('勾选后显示删除说明并提交删除文件', () => {
    const onConfirm = jest.fn();

    render(
      <RemoveTasksDialog
        open
        tasks={[createTask()]}
        onConfirm={onConfirm}
        onCancel={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox'));

    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(
      screen.getByText('文件将按设置移入回收站或永久删除。'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '移除并删除文件' }));

    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it('批量操作默认勾选并展示预计释放空间', () => {
    render(
      <RemoveTasksDialog
        open
        tasks={[
          createTask({ id: 'gid-1', completedBytes: 1024 }),
          createTask({ id: 'gid-2', completedBytes: 2048 }),
        ]}
        defaultDeleteFiles
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />,
    );

    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(screen.getByText('预计释放空间')).toBeInTheDocument();
    expect(screen.getByText('3.0 KB')).toBeInTheDocument();
    expect(screen.getByText('移除 2 个任务')).toBeInTheDocument();
  });
});
