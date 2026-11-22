import { act, renderHook, waitFor } from '@testing-library/react';
import {
  useGetActiveTaskList,
  useGetStoppedTaskList,
  useGetWaitingTaskList,
} from '../../../../../../apis/aria2/query';
import { useQueryActivity } from '../../../../../../apis/aria2/downloader';
import { t } from '../../../../i18n';
import type { TaskInfo } from '../../../../../../apis/aria2/query';
import { useDownloadTasks } from '../useDownloadTasks';

jest.mock('../../../../../../apis/aria2/query', () => ({
  useGetActiveTaskList: jest.fn(),
  useGetWaitingTaskList: jest.fn(),
  useGetStoppedTaskList: jest.fn(),
}));

jest.mock('../../../../../../apis/aria2/downloader', () => ({
  useQueryActivity: jest.fn(),
}));

/** 活动列表 hook mock */
const mockedActive = useGetActiveTaskList as jest.Mock;
/** 等待列表 hook mock */
const mockedWaiting = useGetWaitingTaskList as jest.Mock;
/** 停止列表 hook mock */
const mockedStopped = useGetStoppedTaskList as jest.Mock;
/** 活动事件 hook mock */
const mockedActivity = useQueryActivity as jest.Mock;

/** 活动列表刷新 */
const refetchActive = jest.fn();
/** 等待列表刷新 */
const refetchWaiting = jest.fn();
/** 停止列表刷新 */
const refetchStopped = jest.fn();
/** 活动事件刷新 */
const refetchActivity = jest.fn();

/** 监控事件监听器 */
type MonitorListener = (...args: unknown[]) => void;

/** 当前注册的事件监听器 */
let listener: MonitorListener | null = null;

/** 取消订阅 mock */
const unsubscribe = jest.fn();

/**
 * 注册窗口 IPC 监听
 */
const installIpc = () => {
  const on = jest.fn((_channel: unknown, handler: MonitorListener) => {
    listener = handler;
    return unsubscribe;
  });
  (window as unknown as { electron: { ipcRenderer: { on: jest.Mock } } }).electron =
    { ipcRenderer: { on } };
};

/**
 * 派发一条监控事件
 * @param payload 事件负载
 */
const emit = (payload: unknown) => {
  act(() => {
    listener?.(payload);
  });
};

/**
 * 构造接口任务
 * @param overrides 覆盖字段
 * @returns 接口任务
 */
const createTaskInfo = (overrides: Partial<TaskInfo> = {}): TaskInfo => ({
  gid: 'gid-1',
  status: 'active',
  totalLength: '2048',
  completedLength: '1024',
  uploadLength: '0',
  downloadSpeed: '512',
  uploadSpeed: '0',
  connections: '2',
  dir: '/downloads',
  errorCode: '0',
  errorMessage: '',
  files: [
    {
      index: '1',
      path: '/downloads/demo.zip',
      length: '2048',
      completedLength: '1024',
      selected: 'true',
      uris: [{ uri: 'https://example.com/demo.zip', status: 'used' }],
    },
  ],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  listener = null;
  installIpc();
  mockedActive.mockReturnValue([{ data: [], loading: false }, refetchActive]);
  mockedWaiting.mockReturnValue([{ data: [], loading: false }, refetchWaiting]);
  mockedStopped.mockReturnValue([{ data: [], loading: false }, refetchStopped]);
  mockedActivity.mockReturnValue([{ data: { events: [] } }, refetchActivity]);
});

describe('useDownloadTasks', () => {
  it('接口快照合并为任务视图并补齐时间', async () => {
    mockedActive.mockReturnValue([
      { data: [createTaskInfo()], loading: false },
      refetchActive,
    ]);
    mockedActivity.mockReturnValue([
      {
        data: {
          events: [
            { gid: 'gid-1', action: 'add', createTime: 200 },
            { gid: 'gid-1', action: 'add', createTime: 100 },
            { gid: 'gid-1', action: 'complete', createTime: 300 },
            { gid: 'gid-1', action: 'complete', createTime: 400 },
          ],
        },
      },
      refetchActivity,
    ]);
    const { result } = renderHook(() => useDownloadTasks());

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.tasks).toHaveLength(1);
    const task = result.current.tasks[0];
    expect(task.name).toBe('demo.zip');
    expect(task.totalBytes).toBe(2048);
    expect(task.completedBytes).toBe(1024);
    expect(task.createdAt).toBe(100);
    expect(task.finishedAt).toBe(400);
    expect(task.uris).toEqual(['https://example.com/demo.zip']);
  });

  it('快照加载中保持加载态', () => {
    mockedActive.mockReturnValue([
      { data: undefined, loading: true },
      refetchActive,
    ]);
    const { result } = renderHook(() => useDownloadTasks());

    expect(result.current.isLoading).toBe(true);
    expect(result.current.error).toBe('');
  });

  it('快照错误时暴露错误信息并结束加载', async () => {
    mockedActive.mockReturnValue([
      { data: undefined, loading: false, error: new Error('engine down') },
      refetchActive,
    ]);
    const { result } = renderHook(() => useDownloadTasks());

    await waitFor(() => expect(result.current.error).toBe('engine down'));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.tasks).toEqual([]);
  });

  it('快照错误缺少信息时使用加载失败兜底文案', async () => {
    mockedActive.mockReturnValue([
      { data: undefined, loading: false, error: {} },
      refetchActive,
    ]);
    const { result } = renderHook(() => useDownloadTasks());

    await waitFor(() =>
      expect(result.current.error).toBe(t('Failed to load downloads')),
    );
    expect(result.current.isLoading).toBe(false);
  });

  it('任务事件优先于接口快照', async () => {
    mockedActive.mockReturnValue([
      { data: [createTaskInfo({ gid: 'snapshot' })], loading: false },
      refetchActive,
    ]);
    const { result } = renderHook(() => useDownloadTasks());
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));

    emit({
      type: 'task-updated',
      data: [
        {
          gid: 'live-1',
          name: 'live.zip',
          status: 'active',
          totalLength: 100,
          completedLength: 50,
          downloadSpeed: 10,
          uploadSpeed: 0,
          connections: 1,
          dir: '/downloads',
          errorCode: '0',
          errorMessage: '',
          isBitTorrent: false,
          seeder: false,
          numSeeders: 0,
          uris: [],
          createdAt: 0,
        },
      ],
    });

    await waitFor(() => expect(result.current.tasks[0]?.id).toBe('live-1'));
    expect(result.current.tasks[0].name).toBe('live.zip');
    expect(result.current.isLoading).toBe(false);
  });

  it('活动事件触发刷新', async () => {
    renderHook(() => useDownloadTasks());

    emit({ type: 'activity-updated' });

    expect(refetchActivity).toHaveBeenCalledWith({
      data: { dayCount: 371, sampleLimit: 1 },
    });
  });

  it('引擎离线时回退快照并给出离线提示', async () => {
    const { result } = renderHook(() => useDownloadTasks());

    emit({ type: 'engine-state', data: { online: false } });

    expect(result.current.offline).toBe(true);
    expect(result.current.error).toBe(
      t('Download engine is not connected; check the engine status and try again'),
    );
    expect(refetchActive).toHaveBeenCalled();
    expect(refetchWaiting).toHaveBeenCalled();
    expect(refetchStopped).toHaveBeenCalled();
  });

  it('引擎恢复在线时清除离线状态', async () => {
    const { result } = renderHook(() => useDownloadTasks());

    emit({ type: 'engine-state', data: { online: false } });
    expect(result.current.offline).toBe(true);

    emit({ type: 'engine-state', data: { online: true } });
    expect(result.current.offline).toBe(false);
  });

  it('重试时重置状态并重新拉取快照', async () => {
    const { result } = renderHook(() => useDownloadTasks());

    act(() => {
      result.current.retry();
    });

    expect(refetchActive).toHaveBeenCalled();
    expect(refetchWaiting).toHaveBeenCalled();
    expect(refetchStopped).toHaveBeenCalled();
  });

  it('等待与停止列表分别合并到任务视图', async () => {
    mockedWaiting.mockReturnValue([
      {
        data: [
          createTaskInfo({
            gid: 'gid-waiting',
            status: 'waiting',
            files: [
              {
                index: '1',
                path: '/downloads/waiting.bin',
                length: '2048',
                completedLength: '0',
                selected: 'true',
                uris: [],
              },
            ],
          }),
        ],
        loading: false,
      },
      refetchWaiting,
    ]);
    mockedStopped.mockReturnValue([
      {
        data: [
          createTaskInfo({
            gid: 'gid-stopped',
            status: 'complete',
            files: [
              {
                index: '1',
                path: '/downloads/stopped.bin',
                length: '2048',
                completedLength: '2048',
                selected: 'true',
                uris: [],
              },
            ],
          }),
        ],
        loading: false,
      },
      refetchStopped,
    ]);
    const { result } = renderHook(() => useDownloadTasks());

    await waitFor(() => expect(result.current.tasks).toHaveLength(2));
    const ids = result.current.tasks.map((task) => task.id);
    expect(ids).toEqual(['gid-waiting', 'gid-stopped']);
    expect(result.current.tasks[0].name).toBe('waiting.bin');
    expect(result.current.tasks[1].name).toBe('stopped.bin');
  });

  it('活动事件只记录添加与完成时间', async () => {
    mockedActive.mockReturnValue([
      {
        data: [
          createTaskInfo({ gid: 'gid-add' }),
          createTaskInfo({ gid: 'gid-complete' }),
        ],
        loading: false,
      },
      refetchActive,
    ]);
    mockedActivity.mockReturnValue([
      {
        data: {
          events: [
            { gid: 'gid-add', action: 'add', createTime: 500 },
            { gid: 'gid-complete', action: 'complete', createTime: 800 },
          ],
        },
      },
      refetchActivity,
    ]);
    const { result } = renderHook(() => useDownloadTasks());

    await waitFor(() => expect(result.current.tasks).toHaveLength(2));
    const addTask = result.current.tasks.find((task) => task.id === 'gid-add');
    const completeTask = result.current.tasks.find(
      (task) => task.id === 'gid-complete',
    );
    expect(addTask?.createdAt).toBe(500);
    expect(addTask?.finishedAt).toBe(0);
    expect(completeTask?.createdAt).toBe(0);
    expect(completeTask?.finishedAt).toBe(800);
  });

  it('引擎离线后清空实时事件并回退快照', async () => {
    mockedActive.mockReturnValue([
      { data: [createTaskInfo({ gid: 'snapshot-1' })], loading: false },
      refetchActive,
    ]);
    const { result } = renderHook(() => useDownloadTasks());
    await waitFor(() => expect(result.current.tasks[0]?.id).toBe('snapshot-1'));

    emit({
      type: 'task-updated',
      data: [
        {
          gid: 'live-1',
          name: 'live.zip',
          status: 'active',
          totalLength: 100,
          completedLength: 50,
          downloadSpeed: 10,
          uploadSpeed: 0,
          connections: 1,
          dir: '/downloads',
          errorCode: '0',
          errorMessage: '',
          isBitTorrent: false,
          seeder: false,
          numSeeders: 0,
          uris: [],
          createdAt: 0,
        },
      ],
    });
    expect(result.current.tasks[0]?.id).toBe('live-1');

    emit({ type: 'engine-state', data: { online: false } });

    expect(result.current.offline).toBe(true);
    expect(result.current.tasks[0]?.id).toBe('snapshot-1');
  });

  it('重试后重新进入加载态', async () => {
    const { result } = renderHook(() => useDownloadTasks());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    emit({
      type: 'task-updated',
      data: [
        {
          gid: 'live-1',
          name: 'live.zip',
          status: 'active',
          totalLength: 100,
          completedLength: 50,
          downloadSpeed: 10,
          uploadSpeed: 0,
          connections: 1,
          dir: '/downloads',
          errorCode: '0',
          errorMessage: '',
          isBitTorrent: false,
          seeder: false,
          numSeeders: 0,
          uris: [],
          createdAt: 0,
        },
      ],
    });
    expect(result.current.isLoading).toBe(false);

    mockedActive.mockReturnValue([
      { data: undefined, loading: true },
      refetchActive,
    ]);
    act(() => {
      result.current.retry();
    });

    await waitFor(() => expect(result.current.isLoading).toBe(true));
    expect(result.current.offline).toBe(false);
    expect(refetchActive).toHaveBeenCalled();
  });

  it('卸载时取消事件订阅', () => {
    const { unmount } = renderHook(() => useDownloadTasks());

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
