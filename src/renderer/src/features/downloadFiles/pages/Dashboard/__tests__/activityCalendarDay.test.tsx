import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { QueryActivityResponse } from '../../../../../apis/aria2/downloader';
import type { DownloadTaskView } from '../../Downloads/types';
import type { ActivityTileData } from '../hooks/useDashboardData';
import { ActivityTile } from '../components/ActivityTile';
import { getTodayKey, toDateKey } from '../utils/activityCalendar';

/** 暂停接口 */
const mockPause = jest.fn();
/** 恢复接口 */
const mockResume = jest.fn();
/** 重试接口 */
const mockReAdd = jest.fn();
/** 导航 */
const mockNavigate = jest.fn();
/** 设置筛选 */
const mockSetFilter = jest.fn();
/** 设置聚焦任务 */
const mockSetFocusTaskId = jest.fn();

jest.mock('../../../../../apis/aria2/task', () => ({
  ...jest.requireActual('../../../../../apis/aria2/task'),
  usePauseTask: () => [null, mockPause],
  useResumeTask: () => [null, mockResume],
  useReAddTask: () => [null, mockReAdd],
}));

jest.mock('../../../providers/useDownloadCenterNav', () => ({
  useDownloadCenterNav: () => ({
    navigate: mockNavigate,
    setFilter: mockSetFilter,
    setFocusTaskId: mockSetFocusTaskId,
    setFocusGroupId: jest.fn(),
    openAddTask: jest.fn(),
  }),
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
  totalBytes: 4096,
  completedBytes: 2048,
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

/** 今天零点 */
const todayStart = new Date();
todayStart.setHours(0, 0, 0, 0);
/** 昨天零点 */
const yesterdayStart = new Date(todayStart);
yesterdayStart.setDate(todayStart.getDate() - 1);
/** 昨天日期键 */
const yesterdayKey = toDateKey(yesterdayStart);
/** 昨天时间点 */
const yesterdayAt = new Date(yesterdayStart);
yesterdayAt.setHours(10, 0, 0, 0);

/** 活动快照夹具 */
const snapshot: QueryActivityResponse = {
  generation: 'generation-1',
  revision: 1,
  coverage: {
    trackingStartedAt: yesterdayStart.getTime(),
    coverageGapAt: null,
  },
  days: [
    {
      dateKey: yesterdayKey,
      submitted: 2,
      downloadCompleted: 1,
      recoveredDownloadCompleted: 0,
    },
    {
      dateKey: getTodayKey(),
      submitted: 0,
      downloadCompleted: 0,
      recoveredDownloadCompleted: 0,
    },
  ],
  accuracy: 'exact',
  range: { fromMs: yesterdayStart.getTime(), toMs: todayStart.getTime() },
  samples: [],
  events: [
    {
      id: 1,
      gid: 'failed-1',
      action: 'error',
      status: 'error',
      name: '失败事件',
      detail: 'network',
      createTime: yesterdayAt.getTime(),
    },
  ],
};

/** 活动磁贴夹具 */
const activity: ActivityTileData = {
  state: 'ready',
  snapshot,
  retry: jest.fn(),
};

/** 滚动接口 */
const scrollIntoView = jest.fn();

describe('activity calendar day selection', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPause.mockResolvedValue('ok');
    mockResume.mockResolvedValue('ok');
    mockReAdd.mockResolvedValue('ok');
  });

  it('点击日期展示当天统计与空态', () => {
    render(<ActivityTile activity={activity} tasks={[]} span={{ w: 2, h: 2 }} />);
    const cell = document.querySelector<HTMLButtonElement>(
      `[data-date-key="${yesterdayKey}"]`,
    );
    expect(cell).not.toBeNull();

    fireEvent.click(cell as HTMLButtonElement);

    expect(cell).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('activity-day-stats')).toHaveTextContent('提交 2');
    expect(screen.getByTestId('activity-day-stats')).toHaveTextContent('完成 1');
    expect(screen.getByTestId('activity-day-stats')).toHaveTextContent('失败 1');
    expect(screen.getByTestId('activity-day-empty')).toHaveTextContent(
      '当天暂无任务',
    );
  });

  it('键盘 Enter 与空格选中日期', () => {
    render(<ActivityTile activity={activity} tasks={[]} span={{ w: 2, h: 2 }} />);
    const cell = document.querySelector<HTMLButtonElement>(
      `[data-date-key="${yesterdayKey}"]`,
    );
    expect(cell).not.toBeNull();

    act(() => {
      cell?.focus();
    });
    fireEvent.keyDown(cell as HTMLButtonElement, { key: 'Enter' });
    expect(cell).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('activity-day-stats')).toBeInTheDocument();

    const todayCell = document.querySelector<HTMLButtonElement>(
      `[data-date-key="${getTodayKey()}"]`,
    );
    act(() => {
      todayCell?.focus();
    });
    fireEvent.keyDown(todayCell as HTMLButtonElement, { key: ' ' });
    expect(todayCell).toHaveAttribute('aria-selected', 'true');
  });

  it('方向键按周和按天移动', () => {
    render(<ActivityTile activity={activity} tasks={[]} span={{ w: 2, h: 2 }} />);
    const cell = document.querySelector<HTMLButtonElement>(
      `[data-date-key="${getTodayKey()}"]`,
    );
    expect(cell).not.toBeNull();

    act(() => {
      cell?.focus();
    });
    fireEvent.keyDown(cell as HTMLButtonElement, { key: 'ArrowLeft' });
    const weekAgo = new Date(todayStart);
    weekAgo.setDate(todayStart.getDate() - 7);
    expect(
      document.querySelector(
        `[data-date-key="${toDateKey(weekAgo)}"]`,
      ),
    ).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(cell as HTMLButtonElement, { key: 'ArrowRight' });
    expect(cell).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(cell as HTMLButtonElement, { key: 'ArrowUp' });
    const yesterday = new Date(todayStart);
    yesterday.setDate(todayStart.getDate() - 1);
    expect(
      document.querySelector(
        `[data-date-key="${toDateKey(yesterday)}"]`,
      ),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('当天存在任务时选中并滚动到任务', () => {
    const task = createTask({
      id: 'day-task-1',
      name: '昨日任务',
      status: 'error',
      tone: 'error',
      statusText: '失败',
      createdAt: yesterdayAt.getTime(),
      finishedAt: yesterdayAt.getTime() + 1000,
    });
    render(
      <ActivityTile
        activity={activity}
        tasks={[task]}
        span={{ w: 2, h: 2 }}
      />,
    );
    const cell = document.querySelector<HTMLButtonElement>(
      `[data-date-key="${yesterdayKey}"]`,
    );
    expect(cell).not.toBeNull();

    fireEvent.click(cell as HTMLButtonElement);

    expect(screen.getByText('昨日任务')).toBeInTheDocument();
    expect(screen.getByTestId('activity-day-task-day-task-1')).toHaveAttribute(
      'data-selected',
      'true',
    );
    expect(scrollIntoView).toHaveBeenCalled();
  });
});
