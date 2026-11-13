import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TrackersTab } from '../TrackersTab';
import type { DownloadTaskView } from '../../../types';
import type { TaskStatus } from '../../../../../../../apis/aria2/query';

/** Tracker 请求 mock */
const changeTrackers = jest.fn();
/** 暂停 mock */
const pauseTask = jest.fn();
/** 恢复 mock */
const resumeTask = jest.fn();

jest.mock('../../../../../../../apis/aria2/query', () => ({
  useChangeTaskTrackers: () => [{}, changeTrackers],
}));

jest.mock('../../../../../../../apis/aria2/task', () => ({
  usePauseTask: () => [{}, pauseTask],
  useResumeTask: () => [{}, resumeTask],
}));

jest.mock('../../../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    warning: jest.fn(),
    info: jest.fn(),
    loading: jest.fn(),
    open: jest.fn(),
    confirm: jest.fn(),
  }),
}));

/** 任务视图 */
const task: DownloadTaskView = {
  id: 'gid-1',
  name: 'demo',
  type: 'bt',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 200,
  downloadSpeed: 100,
  uploadSpeed: 20,
  connections: 2,
  etaSeconds: 8,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: true,
  uris: ['magnet:?xt=urn:btih:demo'],
  isSeeding: false,
};

/** 任务状态 */
const status: TaskStatus = {
  gid: 'gid-1',
  status: 'active',
  totalLength: '1000',
  completedLength: '200',
  uploadLength: '50',
  downloadSpeed: '100',
  uploadSpeed: '20',
  connections: '2',
  dir: 'C:/downloads',
  files: [],
  bittorrent: {
    announceList: [['udp://native.example:80/announce']],
    comment: '',
    creationDate: 0,
    mode: 'multi',
    info: { name: 'demo' },
  },
  verifiedLength: '0',
  verifyIntegrityPending: 'false',
};

/** 预览计划 */
const plan = {
  original: ['udp://native.example:80/announce'],
  effective: ['udp://native.example:80/announce'],
  globalEffective: ['udp://global.example:80/announce'],
  blacklist: [],
  added: ['udp://global.example:80/announce'],
  removed: [],
  retained: ['udp://native.example:80/announce'],
  excluded: [],
  nextTrackers: [
    'udp://native.example:80/announce',
    'udp://global.example:80/announce',
  ],
  driftCount: 1,
  requiresPause: true,
  isPrivate: false,
  privateKnown: true,
};

describe('TrackersTab', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    changeTrackers.mockImplementation(
      (config: { data: { mode?: string } }) => {
        if (config.data.mode === 'preview') {
          return Promise.resolve({
            data: { trackers: plan.nextTrackers, plan },
          });
        }
        return Promise.resolve({ data: { trackers: plan.nextTrackers } });
      },
    );
    pauseTask.mockResolvedValue({ data: '' });
    resumeTask.mockResolvedValue({ data: '' });
  });

  it('应用同步计划时先暂停再写入最后恢复', async () => {
    const onRefresh = jest.fn().mockResolvedValue(undefined);

    render(
      <TrackersTab task={task} status={status} onRefresh={onRefresh} />,
    );

    const syncButton = await screen.findByText('同步全局');
    fireEvent.click(syncButton);
    fireEvent.click(
      await screen.findByRole('button', { name: /应\s*用/ }),
    );

    await waitFor(() => {
      expect(pauseTask).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
      expect(changeTrackers).toHaveBeenCalledWith({
        data: {
          gid: 'gid-1',
          trackers: plan.nextTrackers,
          mode: 'write',
        },
      });
      expect(resumeTask).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    });

    expect(pauseTask.mock.invocationCallOrder[0]).toBeLessThan(
      changeTrackers.mock.invocationCallOrder[1],
    );
    expect(changeTrackers.mock.invocationCallOrder[1]).toBeLessThan(
      resumeTask.mock.invocationCallOrder[0],
    );
  });

  it('写入失败时恢复任务原活动状态', async () => {
    changeTrackers.mockImplementation(
      (config: { data: { mode?: string } }) => {
        if (config.data.mode === 'preview') {
          return Promise.resolve({
            data: { trackers: plan.nextTrackers, plan },
          });
        }
        return Promise.reject(new Error('写入失败'));
      },
    );

    render(
      <TrackersTab task={task} status={status} onRefresh={jest.fn()} />,
    );

    fireEvent.click(await screen.findByText('同步全局'));
    fireEvent.click(
      await screen.findByRole('button', { name: /应\s*用/ }),
    );

    await waitFor(() => {
      expect(pauseTask).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
      expect(resumeTask).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    });
  });

  it('终态任务只读并避免读取 Tracker 计划', async () => {
    const completedTask = { ...task, status: 'complete' };

    render(
      <TrackersTab
        task={completedTask}
        status={{ ...status, status: 'complete' }}
        onRefresh={jest.fn()}
      />,
    );

    expect(
      screen.getByText('任务已完成，Tracker 只读'),
    ).toBeInTheDocument();
    expect(screen.queryByText('编辑 Tracker')).not.toBeInTheDocument();
    expect(changeTrackers).not.toHaveBeenCalled();
  });
});
