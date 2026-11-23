import React from 'react';
import { render, screen } from '@testing-library/react';
import { OverviewTab } from '../OverviewTab';
import type { DownloadTaskView } from '../../../types';
import type { TaskStatus } from '../../../../../../../apis/aria2/query';
import { classifyAria2TaskError } from '../../../../../../../../../shared/download/taskErrorDiagnosis';

/** 任务视图 */
const task: DownloadTaskView = {
  id: 'gid-1',
  name: 'demo',
  type: 'bt',
  status: 'active',
  tone: 'seeding',
  statusText: '做种中',
  totalBytes: 1000,
  completedBytes: 200,
  downloadSpeed: 0,
  uploadSpeed: 20,
  connections: 2,
  etaSeconds: 0,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: true,
  uris: [],
  isSeeding: true,
};

/** 任务状态 */
const status: TaskStatus = {
  gid: 'gid-1',
  status: 'active',
  totalLength: '1000',
  completedLength: '200',
  uploadLength: '500',
  downloadSpeed: '0',
  uploadSpeed: '20',
  connections: '2',
  dir: 'C:/downloads',
  files: [],
  bittorrent: {
    announceList: [],
    comment: '',
    creationDate: 0,
    mode: 'multi',
    info: { name: 'demo' },
  },
  verifiedLength: '0',
  verifyIntegrityPending: 'false',
};

describe('OverviewTab', () => {
  it('展示做种时长、分享率与做种限制', () => {
    const now = new Date('2026-01-01T01:00:00.000Z').getTime();
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const seedingTask = {
      ...task,
      finishedAt: now - 10 * 60 * 1000,
    };

    render(
      <OverviewTab
        task={seedingTask}
        status={status}
        options={{ 'seed-time': '2880', 'seed-ratio': '2' }}
        events={[]}
      />,
    );

    expect(screen.getByText('分享率')).toBeInTheDocument();
    expect(screen.getByText('2.50')).toBeInTheDocument();
    expect(screen.getByText('分享率目标')).toBeInTheDocument();
    expect(screen.getByText('2.00')).toBeInTheDocument();
    expect(screen.getByText('做种时长')).toBeInTheDocument();
    expect(screen.getByText('00:10:00')).toBeInTheDocument();
    expect(screen.getByText('做种时限')).toBeInTheDocument();
    expect(screen.getByText('48 小时')).toBeInTheDocument();

    jest.restoreAllMocks();
  });

  it('展示生命周期传输数据与活动时长', () => {
    const now = new Date('2026-01-01T02:00:00.000Z').getTime();
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const lifecycleTask: DownloadTaskView = {
      ...task,
      isSeeding: false,
      createdAt: now - 60 * 60 * 1000,
      finishedAt: now - 10 * 60 * 1000,
    };

    render(<OverviewTab task={lifecycleTask} status={status} events={[]} />);

    expect(screen.getByText('生命周期传输')).toBeInTheDocument();
    expect(screen.getByText('累计下载')).toBeInTheDocument();
    expect(screen.getAllByText('200 B').length).toBeGreaterThan(0);
    expect(screen.getAllByText('累计上传').length).toBeGreaterThan(0);
    expect(screen.getAllByText('500 B').length).toBeGreaterThan(0);
    expect(screen.getByText('活动时长')).toBeInTheDocument();
    expect(screen.getByText('00:50:00')).toBeInTheDocument();

    jest.restoreAllMocks();
  });

  it('做种起点缺失时提示且不伪造做种时长', () => {
    const now = new Date('2026-01-01T01:00:00.000Z').getTime();
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const missingStartTask: DownloadTaskView = {
      ...task,
      isSeeding: true,
      createdAt: now - 60 * 60 * 1000,
      finishedAt: 0,
    };

    render(<OverviewTab task={missingStartTask} status={status} events={[]} />);

    expect(
      screen.getByText('做种起点缺失，无法计算做种时长'),
    ).toBeInTheDocument();
    expect(screen.getByText('做种时长')).toBeInTheDocument();

    jest.restoreAllMocks();
  });

  it('缺少生命周期字段时展示空态且不崩溃', () => {
    const emptyTask: DownloadTaskView = {
      ...task,
      isBitTorrent: false,
      isSeeding: false,
      totalBytes: 0,
      completedBytes: 0,
      createdAt: 0,
      finishedAt: 0,
    };

    render(<OverviewTab task={emptyTask} status={undefined} events={[]} />);

    expect(screen.getByText('暂无生命周期传输数据')).toBeInTheDocument();
  });

  it('展示错误分类与修复建议', () => {
    const failedTask: DownloadTaskView = {
      ...task,
      status: 'error',
      tone: 'error',
      statusText: '错误',
      isSeeding: false,
      errorMessage: 'HTTP 403 Forbidden',
      errorDiagnosis: classifyAria2TaskError({
        errorCode: '1',
        errorMessage: 'HTTP 403 Forbidden',
      }),
    };

    render(<OverviewTab task={failedTask} status={status} events={[]} />);

    expect(screen.getByText('需要授权或授权已失效')).toBeInTheDocument();
    expect(screen.getByText('不可重试')).toBeInTheDocument();
    expect(
      screen.getByText(/签名失效时重复重试无效/),
    ).toBeInTheDocument();
    expect(screen.getByText(/HTTP 403 Forbidden/)).toBeInTheDocument();
  });
});
