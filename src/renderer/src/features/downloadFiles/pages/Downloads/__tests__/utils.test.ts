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

  it('映射存储管理标记', () => {
    expect(toTaskView(createTask()).canManageStorage).toBeUndefined();
    expect(
      toTaskView(createTask({ canManageStorage: true })).canManageStorage,
    ).toBe(true);
    expect(
      toTaskView(createTask({ canManageStorage: false })).canManageStorage,
    ).toBe(false);
  });

  it('错误码优先判定为错误状态', () => {
    const task = toTaskView(
      createTask({ status: 'active', errorCode: '1', errorMessage: '404' }),
    );
    expect(task.status).toBe('error');
    expect(task.statusText).toBe('错误');
  });

  it('已移除任务即使带错误码也保持移除状态', () => {
    const task = toTaskView(
      createTask({ status: 'removed', errorCode: '31' }),
    );
    expect(task.status).toBe('removed');
    expect(task.statusText).toBe('已移除');
  });

  it('错误任务附带分类与修复建议', () => {
    const auth = toTaskView(
      createTask({
        status: 'error',
        errorCode: '1',
        errorMessage: 'HTTP 403 Forbidden',
      }),
    );
    expect(auth.errorDiagnosis?.category).toBe('auth');
    expect(auth.errorDiagnosis?.retryable).toBe(false);
    expect(auth.errorDiagnosis?.suggestion).toContain('令牌');

    const transient = toTaskView(
      createTask({
        status: 'error',
        errorCode: '6',
        errorMessage: 'connection reset by peer',
      }),
    );
    expect(transient.errorDiagnosis?.category).toBe('network');
    expect(transient.errorDiagnosis?.retryable).toBe(true);

    expect(toTaskView(createTask()).errorDiagnosis).toBeUndefined();
  });

  it('BT 任务按做种端标识与完成度判定做种', () => {
    const flagged = toTaskView(
      createTask({
        isBitTorrent: true,
        status: 'active',
        seeder: true,
        totalLength: 1000,
        completedLength: 400,
      }),
    );
    expect(flagged.isSeeding).toBe(true);
    expect(flagged.tone).toBe('seeding');
    expect(flagged.statusText).toBe('做种中');

    const completedActive = toTaskView(
      createTask({
        isBitTorrent: true,
        status: 'active',
        seeder: false,
        totalLength: 1000,
        completedLength: 1000,
      }),
    );
    expect(completedActive.isSeeding).toBe(true);
    expect(completedActive.tone).toBe('seeding');

    const downloading = toTaskView(
      createTask({
        isBitTorrent: true,
        status: 'active',
        totalLength: 1000,
        completedLength: 999,
      }),
    );
    expect(downloading.isSeeding).toBe(false);

    const notBitTorrent = toTaskView(
      createTask({
        isBitTorrent: false,
        status: 'active',
        totalLength: 1000,
        completedLength: 1000,
      }),
    );
    expect(notBitTorrent.isSeeding).toBe(false);

    const completed = toTaskView(
      createTask({
        isBitTorrent: true,
        status: 'complete',
        seeder: false,
      }),
    );
    expect(completed.isSeeding).toBe(false);

    const pausedSeeder = toTaskView(
      createTask({
        isBitTorrent: true,
        status: 'paused',
        seeder: true,
        totalLength: 1000,
        completedLength: 1000,
      }),
    );
    expect(pausedSeeder.isSeeding).toBe(false);
  });

  it('网格模板为名称列保留自适应宽度', () => {
    const template = buildGridTemplate(
      DEFAULT_COLUMNS.filter((column) => column.visible),
    );
    expect(template.startsWith('36px minmax(240px, 1fr)')).toBe(true);
    expect(template).toContain('84px');
  });
});
