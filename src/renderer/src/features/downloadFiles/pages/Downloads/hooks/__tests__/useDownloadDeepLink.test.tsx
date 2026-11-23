import { renderHook, waitFor } from '@testing-library/react';
import {
  useDownloadDeepLink,
  useDownloadDeepLinkFocus,
} from '../useDownloadDeepLink';
import type { DownloadTaskView } from '../../types';

/** 创建样例任务 */
const createTask = (id: string): DownloadTaskView => ({
  id,
  name: `${id}.zip`,
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: 'Downloading',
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
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
});

describe('useDownloadDeepLink', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/downloads');
  });

  it('读取并回写搜索、状态、类型与任务参数', async () => {
    window.history.replaceState(
      {},
      '',
      '/downloads?q=demo&type=bt,magnet&status=error&task=g1',
    );
    const onSearch = jest.fn();
    const onStatus = jest.fn();
    const onType = jest.fn();
    const onFocusTask = jest.fn();
    const { rerender } = renderHook(
      (options: {
        search: string;
        statusFilters: Array<'error'>;
        typeFilters: Array<'bt' | 'magnet'>;
        focusTaskId: string;
      }) =>
        useDownloadDeepLink({
          ...options,
          onSearch,
          onStatus,
          onType,
          onFocusTask,
        }),
      {
        initialProps: {
          search: '',
          statusFilters: [] as Array<'error'>,
          typeFilters: [] as Array<'bt' | 'magnet'>,
          focusTaskId: '',
        },
      },
    );

    expect(onSearch).toHaveBeenCalledWith('demo');
    expect(onStatus).toHaveBeenCalledWith(['error']);
    expect(onType).toHaveBeenCalledWith(['bt', 'magnet']);
    expect(onFocusTask).toHaveBeenCalledWith('g1');

    rerender({
      search: 'next',
      statusFilters: ['error'],
      typeFilters: ['bt'],
      focusTaskId: 'g2',
    });
    await waitFor(() => {
      expect(window.location.search).toContain('q=next');
    });
    expect(window.location.search).toContain('status=error');
    expect(window.location.search).toContain('type=bt');
    expect(window.location.search).toContain('task=g2');
  });

  it('多选状态筛选写入逗号列表以便分享', async () => {
    window.history.replaceState({}, '', '/downloads');
    const noop = jest.fn();
    const { rerender } = renderHook(
      (options: { statusFilters: Array<'active' | 'error'> }) =>
        useDownloadDeepLink({
          search: '',
          statusFilters: options.statusFilters,
          typeFilters: [],
          focusTaskId: null,
          onSearch: noop,
          onStatus: noop,
          onType: noop,
          onFocusTask: noop,
        }),
      { initialProps: { statusFilters: [] as Array<'active' | 'error'> } },
    );

    rerender({ statusFilters: ['active', 'error'] });

    await waitFor(() => {
      expect(
        new URLSearchParams(window.location.search).get('status'),
      ).toBe('active,error');
    });
  });
});

describe('useDownloadDeepLinkFocus', () => {
  it('任务加载完成前不判定删除，加载后聚焦并保持 URL 任务参数', async () => {
    window.history.replaceState({}, '', '/downloads?task=g1&status=error');
    const onFocus = jest.fn();
    const onMissing = jest.fn();
    const noop = jest.fn();
    const tasks = [createTask('g1')];

    /** 组合深链读取、聚焦与回写 */
    const useHarness = (props: {
      focusTaskId: string | null;
      tasks: DownloadTaskView[];
      loading: boolean;
    }) => {
      useDownloadDeepLink({
        search: '',
        statusFilters: ['error'],
        typeFilters: [],
        focusTaskId: props.focusTaskId,
        onSearch: noop,
        onStatus: noop,
        onType: noop,
        onFocusTask: noop,
      });
      useDownloadDeepLinkFocus({
        focusTaskId: props.focusTaskId,
        tasks: props.tasks,
        loading: props.loading,
        onFocus,
        onMissing,
      });
    };

    const { rerender } = renderHook(useHarness, {
      initialProps: {
        focusTaskId: 'g1',
        tasks: [] as DownloadTaskView[],
        loading: true,
      },
    });

    expect(onMissing).not.toHaveBeenCalled();
    expect(onFocus).not.toHaveBeenCalled();

    rerender({ focusTaskId: 'g1', tasks, loading: false });
    expect(onFocus).toHaveBeenCalledWith('g1');
    expect(onMissing).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(window.location.search).toContain('status=error');
    });

    rerender({ focusTaskId: 'g1', tasks: [...tasks], loading: false });
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(window.location.search).toContain('task=g1');
    expect(window.location.search).toContain('status=error');
  });

  it('加载完成后任务不存在时触发缺失回调', () => {
    const onFocus = jest.fn();
    const onMissing = jest.fn();

    renderHook(() =>
      useDownloadDeepLinkFocus({
        focusTaskId: 'missing',
        tasks: [createTask('g1')],
        loading: false,
        onFocus,
        onMissing,
      }),
    );

    expect(onMissing).toHaveBeenCalledTimes(1);
    expect(onFocus).not.toHaveBeenCalled();
  });
});
