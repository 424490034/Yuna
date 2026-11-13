import { dirname, join, resolve } from 'node:path';
import {
  assertNoStorageOverlap,
  buildBtStoragePlan,
  isBtStorageStatusAllowed,
  sanitizeBtStorageName,
} from '../btStoragePlan';
import { buildSyntheticTorrent } from './helpers/torrentFactory';

/** 单文件种子 */
const singleTorrent = buildSyntheticTorrent({
  name: 'file.bin',
  pieceLength: 4,
  multiFile: false,
  files: [{ path: ['file.bin'], data: Buffer.alloc(5) }],
}).torrent;

/** 多文件种子 */
const multiTorrent = buildSyntheticTorrent({
  name: 'root',
  pieceLength: 4,
  multiFile: true,
  files: [
    { path: ['root', 'a.txt'], data: Buffer.from('abc') },
    { path: ['root', 'dir', 'b.bin'], data: Buffer.from('1234567') },
  ],
}).torrent;

/** 构建通用状态参数 */
const statusParams = (status: string, completedLength: number, totalLength = 10) => ({
  status,
  completedLength,
  totalLength,
});

describe('isBtStorageStatusAllowed', () => {
  it('允许已完成、失败、暂停和做种中状态', () => {
    expect(isBtStorageStatusAllowed(statusParams('complete', 10))).toBe(true);
    expect(isBtStorageStatusAllowed(statusParams('error', 10))).toBe(true);
    expect(isBtStorageStatusAllowed(statusParams('paused', 10))).toBe(true);
    expect(isBtStorageStatusAllowed(statusParams('active', 10))).toBe(true);
  });

  it('拒绝下载中、等待、移除和未完成状态', () => {
    expect(isBtStorageStatusAllowed(statusParams('active', 9))).toBe(false);
    expect(isBtStorageStatusAllowed(statusParams('waiting', 10))).toBe(false);
    expect(isBtStorageStatusAllowed(statusParams('removed', 10))).toBe(false);
    expect(isBtStorageStatusAllowed(statusParams('complete', 0, 0))).toBe(false);
  });
});

describe('sanitizeBtStorageName', () => {
  it('规范化名称并接受合法名称', () => {
    expect(sanitizeBtStorageName('  demo')).toBe('demo');
    expect(sanitizeBtStorageName('文件-01')).toBe('文件-01');
  });

  it.each(['', '.', '..', 'a/b', 'a\\b', 'a:b', 'CON', 'name.', 'name ', 'a\u0000b'])(
    '拒绝非法名称：%s',
    (name) => {
      expect(() => sanitizeBtStorageName(name)).toThrow();
    },
  );
});

describe('assertNoStorageOverlap', () => {
  const source = resolve('D:/data/source');
  const child = join(source, 'child');
  const parent = dirname(source);

  it('拒绝双向包含与同路径搬移', () => {
    expect(() => assertNoStorageOverlap(source, child, 'move')).toThrow('不能重叠');
    expect(() => assertNoStorageOverlap(source, parent, 'move')).toThrow('不能重叠');
    expect(() => assertNoStorageOverlap(source, source, 'move')).toThrow('不能重叠');
  });

  it('定位模式允许相同路径', () => {
    expect(() => assertNoStorageOverlap(source, source, 'locate')).not.toThrow();
  });
});

describe('buildBtStoragePlan', () => {
  const taskDir = resolve('D:/tasks');

  it('构建单文件重命名计划', () => {
    const source = resolve('D:/downloads/file.bin');
    const plan = buildBtStoragePlan({
      torrent: singleTorrent,
      taskDir,
      taskFiles: [{ path: source, selected: 'false' }],
      status: 'complete',
      completedLength: 5,
      totalLength: 5,
      mode: 'move',
      targetDir: resolve('D:/target'),
      targetName: 'renamed.bin',
    });

    expect(plan.sourceRoot).toBe(source);
    expect(plan.sourceName).toBe('file.bin');
    expect(plan.targetRoot).toBe(join(resolve('D:/target'), 'renamed.bin'));
    expect(plan.targetName).toBe('renamed.bin');
    expect(plan.multiFile).toBe(false);
    expect(plan.taskOptions).toEqual({});
    expect(plan.files).toEqual([
      {
        index: 0,
        relativePath: '',
        source,
        target: plan.targetRoot,
        length: 5,
        selected: false,
        padding: false,
      },
    ]);
  });

  it('重新校验模式保持源目标一致', () => {
    const source = resolve('D:/downloads/file.bin');
    const plan = buildBtStoragePlan({
      torrent: singleTorrent,
      taskDir,
      taskFiles: [{ path: source }],
      status: 'error',
      completedLength: 5,
      totalLength: 5,
      mode: 'recheck',
    });

    expect(plan.sourceRoot).toBe(source);
    expect(plan.targetRoot).toBe(source);
  });

  it('构建多文件计划并映射选中状态', () => {
    const first = resolve(join(taskDir, 'root', 'a.txt'));
    const second = resolve(join(taskDir, 'root', 'dir', 'b.bin'));
    const plan = buildBtStoragePlan({
      torrent: multiTorrent,
      taskDir,
      taskFiles: [
        { path: first, selected: true },
        { path: second, selected: 'false' },
      ],
      status: 'paused',
      completedLength: 10,
      totalLength: 10,
      mode: 'move',
      targetDir: resolve('D:/target'),
      targetName: 'newroot',
    });

    expect(plan.sourceRoot).toBe(join(taskDir, 'root'));
    expect(plan.sourceName).toBe('root');
    expect(plan.files[0]).toEqual({
      index: 0,
      relativePath: 'a.txt',
      source: first,
      target: join(plan.targetRoot, 'a.txt'),
      length: 3,
      selected: true,
      padding: false,
    });
    expect(plan.files[1].source).toBe(second);
    expect(plan.files[1].relativePath).toBe(join('dir', 'b.bin'));
    expect(plan.files[1].target).toBe(join(plan.targetRoot, 'dir', 'b.bin'));
    expect(plan.files[1].selected).toBe(false);
  });

  it('任务文件缺失时按计划路径生成全部文件', () => {
    const plan = buildBtStoragePlan({
      torrent: multiTorrent,
      taskDir,
      taskFiles: [],
      status: 'complete',
      completedLength: 10,
      totalLength: 10,
      mode: 'locate',
      targetDir: taskDir,
      targetName: 'root',
    });

    expect(plan.files.map((file) => file.selected)).toEqual([true, true]);
    expect(plan.files[0].source).toBe(join(plan.sourceRoot, 'a.txt'));
    expect(plan.files[1].source).toBe(join(plan.sourceRoot, 'dir', 'b.bin'));
  });

  it('拒绝重叠目标与不可用状态', () => {
    expect(() =>
      buildBtStoragePlan({
        torrent: multiTorrent,
        taskDir,
        taskFiles: [],
        status: 'complete',
        completedLength: 10,
        totalLength: 10,
        mode: 'move',
        targetDir: taskDir,
        targetName: 'root',
      }),
    ).toThrow('不能重叠');

    expect(() =>
      buildBtStoragePlan({
        torrent: singleTorrent,
        taskDir,
        taskFiles: [],
        status: 'active',
        completedLength: 3,
        totalLength: 5,
        mode: 'move',
        targetDir: resolve('D:/target'),
      }),
    ).toThrow('不支持存储操作');
  });
});
