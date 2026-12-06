import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Aria2NatStatus } from '../../../../../../../main/utils/aria2/types/monitor';
import type { QueryActivityResponse } from '../../../../../apis/aria2/downloader';
import type { DownloadTaskView } from '../../Downloads/types';
import type {
  ActivityTileData,
  TransferTileData,
} from '../hooks/useDashboardData';
import { EngineTile } from '../components/tiles/EngineTile';
import { SpeedLimitTile } from '../components/tiles/SpeedLimitTile';
import { SpeedTile } from '../components/tiles/SpeedTile';
import { ActiveTile } from '../components/tiles/ActiveTile';
import { TransferTile } from '../components/tiles/TransferTile';
import { TasksTile } from '../components/tiles/TasksTile';
import { NatTile } from '../components/tiles/NatTile';
import { ActivityTile } from '../components/ActivityTile';

jest.mock('../../../../../apis/aria2/app', () => ({
  useLoadConfig: () => [
    {
      data: {
        rpcListenPort: '6800',
        listenPort: 6881,
        maxOverallDownloadLimit: '2M',
        maxOverallUploadLimit: '1M',
      },
    },
    jest.fn(),
  ],
}));

jest.mock('../../../../../apis/aria2/config', () => ({
  useRestartEngine: () => [null, jest.fn()],
  useForceShutdownEngine: () => [null, jest.fn()],
  useResetRpcPort: () => [null, jest.fn()],
  useChangeGlobalOptions: () => [null, jest.fn()],
  useGetEngineStatus: () => [{ data: null }, jest.fn()],
  useGetVersion: () => [{ data: null }, jest.fn()],
  useGetSessionInfo: () => [{ data: null }, jest.fn()],
}));

jest.mock('../../../../../apis/aria2/tracker', () => ({
  useGetNatExternalAddress: () => [{ data: null }, jest.fn()],
  useRefreshNatMapping: () => [null, jest.fn()],
  useGetTrackerState: () => [{ data: null }, jest.fn()],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    warning: jest.fn(),
    loading: jest.fn(),
    open: jest.fn(),
    confirm: jest.fn(),
  }),
}));

jest.mock('../../../providers/useDownloadCenterNav', () => ({
  useDownloadCenterNav: () => ({
    navigate: jest.fn(),
    setFilter: jest.fn(),
    setFocusTaskId: jest.fn(),
    setFocusGroupId: jest.fn(),
    openAddTask: jest.fn(),
  }),
}));

/**
 * 创建任务视图
 * @param overrides 覆盖字段
 * @returns 任务视图
 */
const createTask = (
  overrides: Partial<DownloadTaskView>,
): DownloadTaskView => ({
  id: 'task-1',
  name: '任务1',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 100,
  completedBytes: 50,
  downloadSpeed: 10,
  uploadSpeed: 0,
  connections: 1,
  etaSeconds: 5,
  dir: '/tmp',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
  ...overrides,
});

/** 获取当天日期键 */
const getTodayKey = (): string => {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

/** 当天起止 */
const dayStart = new Date();
dayStart.setHours(0, 0, 0, 0);
const dayEnd = new Date(dayStart);
dayEnd.setDate(dayStart.getDate() + 1);

/** 传输统计夹具 */
const transfer: TransferTileData = {
  state: 'ready',
  retry: jest.fn(),
  snapshot: {
    today: {
      downloadBytes: '1024',
      uploadBytes: '512',
      totalBytes: '1536',
      startedAt: dayStart.getTime(),
      endsAt: dayEnd.getTime(),
      coverageStartedAt: dayStart.getTime(),
    },
    allTime: {
      downloadBytes: '2048',
      uploadBytes: '1024',
      totalBytes: '3072',
      startedAt: dayStart.getTime(),
      coverageStartedAt: dayStart.getTime(),
    },
    range: { startMs: dayStart.getTime(), endMs: dayEnd.getTime() },
    coverage: {
      trackingStartedAt: dayStart.getTime(),
      coverageStartedAt: dayStart.getTime(),
      coverageGapAt: null,
    },
    revision: 1,
    updatedAt: 0,
    accuracy: 'estimated',
  },
};

/** 活动统计夹具 */
const activitySnapshot: QueryActivityResponse = {
  generation: 'generation-1',
  revision: 1,
  coverage: {
    trackingStartedAt: dayStart.getTime(),
    coverageGapAt: null,
  },
  days: [
    {
      dateKey: getTodayKey(),
      submitted: 1,
      downloadCompleted: 0,
      recoveredDownloadCompleted: 0,
    },
  ],
  accuracy: 'exact',
  range: { fromMs: dayStart.getTime(), toMs: dayEnd.getTime() },
  samples: [],
  events: [],
};

/** 活动磁贴夹具 */
const activity: ActivityTileData = {
  state: 'ready',
  snapshot: activitySnapshot,
  retry: jest.fn(),
};

/** NAT 状态夹具 */
const nat: Aria2NatStatus = {
  enabled: true,
  engineRunning: true,
  clientActive: true,
  btPort: 6881,
  dhtPort: 6882,
  mappings: [{ port: 6881, mapped: true }],
  lastError: '',
  lastAttemptAt: 0,
};

describe('dashboard tiles', () => {
  it('引擎磁贴紧凑与详细形态展示不同信息', () => {
    const engine = {
      online: true,
      isRunning: true,
      rpcReady: true,
      version: '1.37.0-motrix',
      port: 6800,
      pid: 123,
      reason: '',
    };
    const { rerender } = render(
      <EngineTile engine={engine} span={{ w: 1, h: 1 }} />,
    );
    expect(screen.getByText('运行中')).toBeInTheDocument();
    expect(screen.getByText('v1.37.0')).toBeInTheDocument();

    rerender(<EngineTile engine={engine} span={{ w: 2, h: 2 }} />);
    expect(screen.getByText('Aria2')).toBeInTheDocument();
    expect(screen.getByText('监听端口')).toBeInTheDocument();
    expect(screen.getByText('进程 PID 123')).toBeInTheDocument();
  });

  it('限速磁贴读取配置值并展示双向上限', () => {
    render(
      <SpeedLimitTile
        limited
        downloadLimit={2 * 1024 * 1024}
        uploadLimit={1024 * 1024}
        onToggle={jest.fn()}
        span={{ w: 1, h: 1 }}
      />,
    );
    expect(
      screen.getByText('下载 2.0 MB/s · 上传 1.0 MB/s'),
    ).toBeInTheDocument();
  });

  it('限速磁贴切换时触发回调', async () => {
    const onToggle = jest.fn();
    render(
      <SpeedLimitTile
        limited={false}
        downloadLimit={0}
        uploadLimit={0}
        onToggle={onToggle}
        span={{ w: 1, h: 1 }}
      />,
    );
    fireEvent.click(screen.getByText('低速'));
    await waitFor(() => expect(onToggle).toHaveBeenCalledWith(true));
  });

  it('速度磁贴紧凑形态隐藏峰值', () => {
    const { rerender } = render(
      <SpeedTile
        kind="down"
        speed={1024 * 1024}
        values={[0, 1024 * 1024]}
        span={{ w: 1, h: 1 }}
      />,
    );
    expect(screen.getByText('1.0 MB')).toBeInTheDocument();
    expect(screen.queryByText(/峰值/)).not.toBeInTheDocument();

    rerender(
      <SpeedTile
        kind="down"
        speed={1024 * 1024}
        values={[0, 1024 * 1024]}
        span={{ w: 2, h: 1 }}
      />,
    );
    expect(screen.getByText('峰值 1.0 MB/s')).toBeInTheDocument();
  });

  it('活跃任务磁贴摘要形态展示分类数量', () => {
    const tasks = [
      createTask({ id: '1', status: 'active' }),
      createTask({ id: '2', status: 'waiting' }),
      createTask({ id: '3', status: 'error', tone: 'error' }),
    ];
    render(<ActiveTile tasks={tasks} activeCount={3} span={{ w: 2, h: 1 }} />);
    expect(screen.getByText('下载中')).toBeInTheDocument();
    expect(screen.getByText('等待')).toBeInTheDocument();
    expect(screen.getByText('做种中 0 · 失败 1')).toBeInTheDocument();
  });

  it('传输磁贴紧凑形态展示今日与累计', () => {
    render(<TransferTile transfer={transfer} span={{ w: 1, h: 1 }} />);
    expect(screen.getByText('今日 1.0 KB · 累计 2.0 KB')).toBeInTheDocument();
  });

  it('任务磁贴紧凑形态限制列表数量', () => {
    const tasks = [
      createTask({ id: '1', name: '任务1' }),
      createTask({ id: '2', name: '任务2' }),
      createTask({ id: '3', name: '任务3' }),
    ];
    render(<TasksTile tasks={tasks} span={{ w: 1, h: 1 }} />);
    expect(screen.getByText('任务1')).toBeInTheDocument();
    expect(screen.getByText('任务2')).toBeInTheDocument();
    expect(screen.queryByText('任务3')).not.toBeInTheDocument();
    expect(screen.getByText('查看全部')).toBeInTheDocument();
  });

  it('NAT 磁贴紧凑形态展示映射数量', () => {
    render(<NatTile nat={nat} span={{ w: 1, h: 1 }} />);
    expect(screen.getByText('已映射')).toBeInTheDocument();
    expect(screen.getByText('BT 6881')).toBeInTheDocument();
    expect(screen.getByText('映射 1')).toBeInTheDocument();
  });

  it('活动日历包含月份、星期与今日/累计信息', () => {
    render(<ActivityTile activity={activity} span={{ w: 2, h: 1 }} />);
    expect(
      screen.getByRole('grid', { name: '任务活动日历' }),
    ).toBeInTheDocument();
    expect(screen.getByText('一')).toBeInTheDocument();
    expect(screen.getByText('三')).toBeInTheDocument();
    expect(screen.getByText('五')).toBeInTheDocument();
    expect(screen.getByText('今日 提交 1 · 完成 0')).toBeInTheDocument();
    expect(screen.getByText('累计 提交 1 · 完成 0')).toBeInTheDocument();
  });

  it('磁贴与活动日历保持最小可读尺寸', () => {
    render(<ActivityTile activity={activity} span={{ w: 2, h: 2 }} />);

    const tile = screen.getByTestId('dashboard-tile');
    const tileStyle = getComputedStyle(tile);
    expect(tileStyle.paddingTop).toBe('20px');
    expect(Number.parseFloat(tileStyle.minHeight)).toBeGreaterThanOrEqual(144);

    const cell = document.querySelector<HTMLElement>('[data-date-key]');
    expect(cell).not.toBeNull();
    expect(
      Number.parseFloat(getComputedStyle(cell as HTMLElement).minHeight),
    ).toBeGreaterThanOrEqual(10);

    const weekdayColumn = screen.getByTestId('activity-weekday-labels');
    const weekdayLabel = weekdayColumn.firstElementChild;
    expect(weekdayLabel).not.toBeNull();
    expect(
      getComputedStyle(weekdayLabel as Element).fontSize,
    ).toBe('10px');

    const monthRow = screen.getByTestId('activity-month-labels');
    const monthLabel = monthRow.firstElementChild;
    expect(monthLabel).not.toBeNull();
    expect(getComputedStyle(monthLabel as Element).fontSize).toBe('10px');
  });

  it('活动磁贴加载失败时展示不可用与重试', () => {
    const retry = jest.fn();
    render(
      <ActivityTile
        activity={{ state: 'unavailable', snapshot: null, retry }}
        span={{ w: 2, h: 1 }}
      />,
    );
    expect(screen.getByText('活动数据不可用')).toBeInTheDocument();
    fireEvent.click(screen.getByText('重试'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('活动磁贴过期时保留快照并提示重试', () => {
    render(
      <ActivityTile
        activity={{ ...activity, state: 'stale' }}
        span={{ w: 2, h: 1 }}
      />,
    );
    expect(screen.getByText('数据可能不是最新')).toBeInTheDocument();
    expect(screen.getByRole('grid', { name: '任务活动日历' })).toBeInTheDocument();
  });

  it('传输磁贴加载失败时展示不可用与重试', () => {
    const retry = jest.fn();
    render(
      <TransferTile
        transfer={{ state: 'unavailable', snapshot: null, retry }}
        span={{ w: 1, h: 1 }}
      />,
    );
    expect(screen.getByText('传输统计不可用')).toBeInTheDocument();
    fireEvent.click(screen.getByText('重试'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('传输磁贴过期时保留快照并提示重试', () => {
    render(
      <TransferTile
        transfer={{ ...transfer, state: 'stale' }}
        span={{ w: 1, h: 1 }}
      />,
    );
    expect(screen.getByText('今日 1.0 KB · 累计 2.0 KB')).toBeInTheDocument();
    expect(screen.getByText('数据可能不是最新')).toBeInTheDocument();
  });
});
