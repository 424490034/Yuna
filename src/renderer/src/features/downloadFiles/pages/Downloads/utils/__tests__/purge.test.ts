import { countPurgeableTasks } from '../purge';
import type { DownloadTaskView } from '../../types';

/**
 * 构造任务视图
 * @param status 任务状态
 * @returns 任务视图
 */
const createTask = (status: string): DownloadTaskView => ({
  id: status,
  name: `${status}.zip`,
  type: 'http',
  status,
  tone: 'downloading',
  statusText: status,
  totalBytes: 100,
  completedBytes: 100,
  downloadSpeed: 0,
  uploadSpeed: 0,
  connections: 0,
  etaSeconds: 0,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
});

describe('countPurgeableTasks', () => {
  it('只统计已完成、失败与已移除任务', () => {
    const tasks = [
      createTask('complete'),
      createTask('error'),
      createTask('removed'),
      createTask('active'),
      createTask('waiting'),
      createTask('paused'),
    ];

    expect(countPurgeableTasks(tasks)).toBe(3);
  });

  it('空列表返回零', () => {
    expect(countPurgeableTasks([])).toBe(0);
  });
});
