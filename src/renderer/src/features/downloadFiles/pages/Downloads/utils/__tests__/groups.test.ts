import { groupDownloadTasks } from '../groups';
import type { DownloadTaskView } from '../../types';

/** 构造任务 */
const task = (overrides: Partial<DownloadTaskView>): DownloadTaskView => ({
  id: 'gid',
  name: 'file',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: 'Downloading',
  totalBytes: 100,
  completedBytes: 50,
  downloadSpeed: 10,
  uploadSpeed: 0,
  connections: 1,
  etaSeconds: 5,
  dir: '/tmp',
  createdAt: 1,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
  ...overrides,
});

describe('groupDownloadTasks', () => {
  it('把同批次任务聚合为一个父行', () => {
    const group = {
      id: 'dlg_1',
      kind: 'filee.engine' as const,
      source: 'ide.filee.engine' as const,
      title: '转换引擎安装',
      createdAt: 1,
    };
    const result = groupDownloadTasks([
      task({
        id: 'a',
        group,
        totalBytes: 100,
        completedBytes: 100,
        status: 'complete',
      }),
      task({
        id: 'b',
        group,
        totalBytes: 200,
        completedBytes: 100,
        status: 'active',
      }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].isGroup).toBe(true);
    expect(result[0].id).toBe('group:dlg_1');
    expect(result[0].totalBytes).toBe(300);
    expect(result[0].completedBytes).toBe(200);
    expect(result[0].childCount).toBe(2);
  });

  it('无批次任务保持扁平', () => {
    const result = groupDownloadTasks([task({ id: 'manual' })]);
    expect(result).toHaveLength(1);
    expect(result[0].isGroup).toBeFalsy();
  });
});
