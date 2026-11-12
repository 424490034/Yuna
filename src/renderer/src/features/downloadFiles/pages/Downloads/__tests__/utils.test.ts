import {
  buildGridTemplate,
  DEFAULT_COLUMNS,
  formatBytes,
  formatDuration,
  formatSpeed,
  getProgress,
  toTone,
  toTaskView,
} from '../utils';
import type { Aria2MonitorTask } from '../../../../../../../main/utils/aria2/types/monitor';

/** 构造监控任务 */
const createTask = (
  overrides: Partial<Aria2MonitorTask> = {},
): Aria2MonitorTask => ({
  gid: 'gid-1',
  name: 'demo.zip',
  status: 'active',
  totalLength: 1000,
  completedLength: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  dir: 'C:/downloads',
  errorCode: '0',
  errorMessage: '',
  isBitTorrent: false,
  createdAt: 0,
  ...overrides,
});

describe('下载列表工具函数', () => {
  it('格式化字节、速度与时长', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatSpeed(0)).toBe('—');
    expect(formatSpeed(2048)).toBe('2.0 KB/s');
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(3661)).toBe('01:01:01');
  });

  it('状态映射与进度计算', () => {
    expect(toTone('active')).toBe('downloading');
    expect(toTone('complete')).toBe('completed');
    expect(toTone('removed')).toBe('neutral');

    const task = toTaskView(createTask());
    expect(task.statusText).toBe('下载中');
    expect(getProgress(task)).toBeCloseTo(40);
    expect(task.etaSeconds).toBeCloseTo(6);
  });

  it('错误码优先判定为错误状态', () => {
    const task = toTaskView(
      createTask({ status: 'active', errorCode: '1', errorMessage: '404' }),
    );
    expect(task.status).toBe('error');
    expect(task.statusText).toBe('错误');
  });

  it('网格模板为名称列保留自适应宽度', () => {
    const template = buildGridTemplate(
      DEFAULT_COLUMNS.filter((column) => column.visible),
    );
    expect(template.startsWith('36px minmax(240px, 1fr)')).toBe(true);
    expect(template).toContain('84px');
  });
});
