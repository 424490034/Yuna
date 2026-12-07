import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { t } from '../../../i18n';
import type { QueryActivityResponse } from '../../../../../apis/aria2/downloader';
import type { DownloadTaskView } from '../../Downloads/types';
import type { ActivityTileData } from '../hooks/useDashboardData';
import { ActivityTile } from '../components/ActivityTile';
import { TasksTile } from '../components/tiles/TasksTile';
import { SpeedLimitTile } from '../components/tiles/SpeedLimitTile';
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
/** 设置聚焦批次 */
const mockSetFocusGroupId = jest.fn();
/** 打开新增任务 */
const mockOpenAddTask = jest.fn();
/** 错误提示 */
const mockMessageError = jest.fn();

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
    setFocusGroupId: mockSetFocusGroupId,
    openAddTask: mockOpenAddTask,
  }),
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => ({
    success: jest.fn(),
    error: mockMessageError,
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

/** 当天起止 */
const dayStart = new Date();
dayStart.setHours(0, 0, 0, 0);
const dayEnd = new Date(dayStart);
dayEnd.setDate(dayStart.getDate() + 1);

/** 活动磁贴夹具 */
const activity: ActivityTileData = {
  state: 'ready',
  retry: jest.fn(),
  snapshot: {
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
        downloadCompleted: 1,
        recoveredDownloadCompleted: 0,
      },
    ],
    accuracy: 'exact',
    range: { fromMs: dayStart.getTime(), toMs: dayEnd.getTime() },
    samples: [],
    events: [],
  } satisfies QueryActivityResponse,
};

describe('dashboard interactions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPause.mockResolvedValue('ok');
    mockResume.mockResolvedValue('ok');
    mockReAdd.mockResolvedValue('ok');
  });

  it('任务磁贴暂停活跃任务', async () => {
    render(
      <TasksTile
        tasks={[createTask({ id: 'active-1', name: '活跃任务' })]}
        span={{ w: 2, h: 2 }}
      />,
    );
    fireEvent.click(screen.getByTestId('task-action-pause-active-1'));
    await waitFor(() =>
      expect(mockPause).toHaveBeenCalledWith({ data: { gid: 'active-1' } }),
    );
  });

  it('任务磁贴恢复已暂停任务', async () => {
    render(
      <TasksTile
        tasks={[
          createTask({
            id: 'paused-1',
            name: '暂停任务',
            status: 'paused',
            tone: 'paused',
            statusText: '已暂停',
          }),
        ]}
        span={{ w: 2, h: 2 }}
      />,
    );
    fireEvent.click(screen.getByTestId('task-action-resume-paused-1'));
    await waitFor(() =>
      expect(mockResume).toHaveBeenCalledWith({ data: { gid: 'paused-1' } }),
    );
  });

  it('任务磁贴重试失败任务', async () => {
    render(
      <TasksTile
        tasks={[
          createTask({
            id: 'error-1',
            name: '失败任务',
            status: 'error',
            tone: 'error',
            statusText: '失败',
          }),
        ]}
        span={{ w: 2, h: 2 }}
      />,
    );
    fireEvent.click(screen.getByTestId('task-action-retry-error-1'));
    await waitFor(() =>
      expect(mockReAdd).toHaveBeenCalledWith({
        data: { gid: 'error-1', mode: 'retry' },
      }),
    );
  });

  it('请求期间禁用按钮并阻止重复提交', async () => {
    let resolvePause: (() => void) | null = null;
    mockPause.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePause = resolve;
        }),
    );
    render(
      <TasksTile
        tasks={[createTask({ id: 'active-2', name: '重复任务' })]}
        span={{ w: 2, h: 2 }}
      />,
    );
    const button = screen.getByTestId('task-action-pause-active-2');
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(mockPause).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolvePause?.();
    });
  });

  it('任务操作失败时展示错误提示', async () => {
    mockPause.mockRejectedValueOnce(new Error('boom'));
    render(
      <TasksTile
        tasks={[createTask({ id: 'active-3', name: '异常任务' })]}
        span={{ w: 2, h: 2 }}
      />,
    );
    fireEvent.click(screen.getByTestId('task-action-pause-active-3'));
    await waitFor(() => expect(mockMessageError).toHaveBeenCalledWith('boom'));
  });

  it('点击任务行打开详情并聚焦任务', () => {
    render(
      <TasksTile
        tasks={[createTask({ id: 'focus-1', name: '聚焦任务' })]}
        span={{ w: 2, h: 2 }}
      />,
    );
    fireEvent.click(screen.getByTestId('task-open-focus-1'));
    expect(mockSetFilter).toHaveBeenCalledWith('all');
    expect(mockSetFocusTaskId).toHaveBeenCalledWith('focus-1');
    expect(mockNavigate).toHaveBeenCalledWith('downloads');
  });

  it('活动磁贴展示实时任务并支持暂停与打开', async () => {
    render(
      <ActivityTile
        activity={activity}
        tasks={[createTask({ id: 'live-1', name: '实时任务' })]}
        span={{ w: 2, h: 2 }}
      />,
    );
    expect(screen.getByText(t('Live activity'))).toBeInTheDocument();
    expect(screen.getByText('实时任务')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('task-action-pause-live-1'));
    await waitFor(() =>
      expect(mockPause).toHaveBeenCalledWith({ data: { gid: 'live-1' } }),
    );

    fireEvent.click(screen.getByTestId('task-open-live-1'));
    expect(mockSetFocusTaskId).toHaveBeenCalledWith('live-1');
    expect(mockNavigate).toHaveBeenCalledWith('downloads');
  });

  it('活动日历支持键盘切换日期', () => {
    render(<ActivityTile activity={activity} span={{ w: 2, h: 2 }} />);
    const todayKey = getTodayKey();
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weekAgoKey = toDateKey(weekAgo);
    const todayCell = document.querySelector(
      `[data-date-key="${todayKey}"]`,
    );
    expect(todayCell).not.toBeNull();
    fireEvent.keyDown(todayCell as Element, { key: 'ArrowLeft' });
    expect(document.activeElement).toHaveAttribute('data-date-key', weekAgoKey);
    expect(screen.getByTestId('activity-selected-day').textContent).toContain(
      weekAgoKey,
    );

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' });
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 6);
    expect(document.activeElement).toHaveAttribute(
      'data-date-key',
      toDateKey(yesterday),
    );
  });

  it('活动日历聚焦日期格展示明细浮层', async () => {
    render(<ActivityTile activity={activity} span={{ w: 2, h: 2 }} />);
    const todayCell = document.querySelector(
      `[data-date-key="${getTodayKey()}"]`,
    );
    expect(todayCell).not.toBeNull();

    const detail = todayCell?.getAttribute('aria-label') ?? '';
    expect(detail).not.toBe('');

    fireEvent.focus(todayCell as Element);
    await waitFor(() => {
      expect(screen.getByRole('tooltip')).toHaveTextContent(detail);
    });

    expect(todayCell).not.toHaveAttribute('title');
  });

  it('活动日历悬停日期格展示明细浮层', async () => {
    render(<ActivityTile activity={activity} span={{ w: 2, h: 2 }} />);
    const todayCell = document.querySelector(
      `[data-date-key="${getTodayKey()}"]`,
    );
    expect(todayCell).not.toBeNull();

    const detail = todayCell?.getAttribute('aria-label') ?? '';
    expect(detail).not.toBe('');

    fireEvent.mouseEnter(todayCell as Element);
    await waitFor(
      () => {
        expect(screen.getByRole('tooltip')).toHaveTextContent(detail);
      },
      { timeout: 3000 },
    );
  });

  it('活动磁贴全部任务入口跳转下载中心', () => {
    render(<ActivityTile activity={activity} span={{ w: 2, h: 2 }} />);
    fireEvent.click(screen.getByText(t('View all')));
    expect(mockSetFilter).toHaveBeenCalledWith('active');
    expect(mockNavigate).toHaveBeenCalledWith('downloads');
  });

  it('限速磁贴支持自动档位切换', async () => {
    const onSelectMode = jest.fn().mockResolvedValue(undefined);
    render(
      <SpeedLimitTile
        limited={false}
        downloadLimit={0}
        uploadLimit={0}
        onToggle={jest.fn()}
        onSelectMode={onSelectMode}
        turtle="off"
        span={{ w: 2, h: 2 }}
      />,
    );
    fireEvent.click(screen.getByText(t('Auto')));
    await waitFor(() => expect(onSelectMode).toHaveBeenCalledWith('auto'));
  });

  it('限速切换期间展示加载并禁用按钮', async () => {
    let resolveMode: (() => void) | null = null;
    const onSelectMode = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveMode = resolve;
        }),
    );
    render(
      <SpeedLimitTile
        limited={false}
        downloadLimit={0}
        uploadLimit={0}
        onToggle={jest.fn()}
        onSelectMode={onSelectMode}
        turtle="off"
        span={{ w: 2, h: 2 }}
      />,
    );
    const button = screen.getByRole('button', { name: t('Auto') });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAttribute('aria-busy', 'true');
    await act(async () => {
      resolveMode?.();
    });
  });

  it('限速切换失败时展示错误', async () => {
    const onSelectMode = jest.fn().mockRejectedValue(new Error('limit-boom'));
    render(
      <SpeedLimitTile
        limited={false}
        downloadLimit={0}
        uploadLimit={0}
        onToggle={jest.fn()}
        onSelectMode={onSelectMode}
        turtle="off"
        span={{ w: 2, h: 2 }}
      />,
    );
    fireEvent.click(screen.getByText(t('Auto')));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('limit-boom'),
    );
  });
});
