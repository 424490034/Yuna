import { filterAndSortTasks } from '../filter';
import type { DownloadTaskType, DownloadTaskView } from '../../types';

/**
 * 构造任务视图
 * @param overrides 覆盖字段
 * @returns 任务视图
 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  etaSeconds: 6,
  dir: 'C:/downloads',
  createdAt: 1,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: ['https://example.com/demo.zip'],
  isSeeding: false,
  ...overrides,
});

/** 任务集合 */
const tasks: DownloadTaskView[] = [
  createTask({ id: 'active', name: 'b.zip', status: 'active', createdAt: 2 }),
  createTask({
    id: 'waiting',
    name: 'a.zip',
    status: 'waiting',
    type: 'ftp',
    createdAt: 1,
  }),
  createTask({
    id: 'paused',
    name: 'c.zip',
    status: 'paused',
    type: 'bt',
    createdAt: 3,
  }),
  createTask({
    id: 'completed',
    name: 'd.zip',
    status: 'complete',
    type: 'magnet',
    createdAt: 4,
  }),
  createTask({
    id: 'error',
    name: 'e.zip',
    status: 'error',
    type: 'metalink',
    createdAt: 5,
  }),
  createTask({ id: 'removed', name: 'f.zip', status: 'removed' }),
];

/** 基础过滤参数 */
const baseOptions = {
  tasks,
  search: '',
  sortColumn: 'createdAt' as const,
  sortDirection: 'desc' as const,
};

describe('下载列表多选筛选', () => {
  it('状态多选按 OR 组合并排除已移除任务', () => {
    const { sorted } = filterAndSortTasks({
      ...baseOptions,
      statusFilters: ['active', 'error'],
    });

    expect(sorted.map((task) => task.id)).toEqual([
      'error',
      'paused',
      'active',
      'waiting',
    ]);
  });

  it('状态与类型多选在各自维度按 OR、维度之间按 AND 组合', () => {
    const { sorted } = filterAndSortTasks({
      ...baseOptions,
      statusFilters: ['completed', 'error'],
      typeFilters: ['magnet', 'metalink'],
    });

    expect(sorted.map((task) => task.id)).toEqual(['error', 'completed']);
  });

  it('筛选可与搜索和排序组合', () => {
    const { sorted } = filterAndSortTasks({
      ...baseOptions,
      statusFilters: ['active'],
      search: 'zip',
      sortColumn: 'name',
      sortDirection: 'asc',
    });

    expect(sorted.map((task) => task.name)).toEqual([
      'a.zip',
      'b.zip',
      'c.zip',
    ]);
  });

  it('统计状态与类型计数', () => {
    const { counts, typeCounts } = filterAndSortTasks(baseOptions);

    expect(counts).toEqual({ all: 5, active: 3, completed: 1, error: 1 });
    expect(typeCounts).toEqual({
      all: 5,
      http: 1,
      ftp: 1,
      bt: 1,
      magnet: 1,
      metalink: 1,
    });
  });

  it('空筛选集合表示全部任务并支持类型筛选', () => {
    const types: DownloadTaskType[] = ['bt', 'ftp'];
    const { sorted } = filterAndSortTasks({
      ...baseOptions,
      statusFilters: [],
      typeFilters: types,
    });

    expect(sorted.map((task) => task.id)).toEqual(['paused', 'waiting']);
  });
});
