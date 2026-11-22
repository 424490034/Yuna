import React from 'react';
import { render, screen } from '@testing-library/react';
import { MultiSelectionSummary } from '../MultiSelectionSummary';
import type { DownloadTaskView } from '../../../types';
import { formatBytes, formatDuration, formatSpeed } from '../../../utils';

/**
 * 创建任务视图
 * @param overrides 覆盖字段
 * @returns 任务视图
 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 500,
  downloadSpeed: 100,
  uploadSpeed: 10,
  connections: 1,
  etaSeconds: 120,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
  ...overrides,
});

describe('MultiSelectionSummary', () => {
  it('汇总总速度、剩余大小与最长剩余时间', () => {
    const tasks = [
      createTask({ id: 'gid-1' }),
      createTask({
        id: 'gid-2',
        downloadSpeed: 200,
        uploadSpeed: 20,
        totalBytes: 2000,
        completedBytes: 1000,
        etaSeconds: 300,
      }),
      createTask({
        id: 'gid-3',
        status: 'complete',
        tone: 'completed',
        statusText: '已完成',
        totalBytes: 500,
        completedBytes: 500,
        downloadSpeed: 0,
        uploadSpeed: 0,
        etaSeconds: null,
      }),
    ];

    render(<MultiSelectionSummary tasks={tasks} />);

    expect(screen.getByText('总大小')).toBeInTheDocument();
    expect(screen.getByText(formatBytes(3500))).toBeInTheDocument();
    expect(screen.getByText(formatBytes(1500))).toBeInTheDocument();
    expect(screen.getByText(formatSpeed(300))).toBeInTheDocument();
    expect(screen.getByText(formatSpeed(30))).toBeInTheDocument();
    expect(screen.getByText('最长剩余时间')).toBeInTheDocument();
    expect(screen.getByText(formatDuration(300))).toBeInTheDocument();
    expect(screen.getByText('1 / 0')).toBeInTheDocument();
  });

  it('没有活动任务或缺少 ETA 时展示占位而不崩溃', () => {
    render(
      <MultiSelectionSummary
        tasks={[
          createTask({
            status: 'complete',
            tone: 'completed',
            statusText: '已完成',
            downloadSpeed: 0,
            uploadSpeed: 0,
            etaSeconds: null,
          }),
        ]}
      />,
    );

    expect(screen.getByText('最长剩余时间')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('空选任务列表仍渲染汇总骨架', () => {
    render(<MultiSelectionSummary tasks={[]} />);

    expect(screen.getByText('任务数量')).toBeInTheDocument();
    expect(screen.getByText('剩余大小')).toBeInTheDocument();
  });
});
