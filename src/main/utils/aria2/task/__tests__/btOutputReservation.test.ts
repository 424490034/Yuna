import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { BtStorageJournalRecord } from '../../types/btStorage';
import {
  attachBtOutputGid,
  clearBtOutputReservations,
  getBtOutputReservations,
  hasReservedOutputOverlap,
  releaseBtOutputReservation,
  releaseMissingBtOutputReservations,
  reserveBtOutput,
  withBtOutputAdmission,
} from '../btOutputReservation';
import {
  assertNoBtStorageOperationOverlap,
  btOutputPaths,
  findBtOutputConflict,
  hasBtControlFile,
} from '../btOutputConflict';
import { directoriesOverlap, outputPathIdentity } from '../outputPathIdentity';

/** 可变的运行中存储记录 */
let mockRunningRecords: BtStorageJournalRecord[] = [];

jest.mock('../../storage/Aria2StorageJournal', () => ({
  getAria2StorageJournal: () => ({
    listRunning: () => mockRunningRecords,
  }),
}));

/** 临时目录列表 */
const tempDirs: string[] = [];

/**
 * 创建临时目录
 * @returns 目录路径
 */
const makeTempDir = async (): Promise<string> => {
  const dir = await mkdtemp(path.join(tmpdir(), 'yuna-bt-output-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(async () => {
  clearBtOutputReservations();
  mockRunningRecords = [];
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe('outputPathIdentity', () => {
  it('识别目录重叠', () => {
    const root = path.resolve('/downloads');
    expect(directoriesOverlap(root, path.join(root, 'a'))).toBe(true);
    expect(directoriesOverlap(path.join(root, 'a'), path.join(root, 'b'))).toBe(
      false,
    );
    expect(outputPathIdentity(root.toUpperCase())).toBe(
      process.platform === 'win32' || process.platform === 'darwin'
        ? outputPathIdentity(root)
        : root.toUpperCase(),
    );
  });
});

describe('bt 输出冲突检测', () => {
  it('检测负载文件与 .aria2 控制文件', async () => {
    const dir = await makeTempDir();
    const payload = path.join(dir, 'file.bin');
    expect(await findBtOutputConflict(dir, 'file.bin', false)).toBeNull();
    await writeFile(`${payload}.aria2`, 'control');
    expect(await hasBtControlFile(payload)).toBe(true);
    expect(await findBtOutputConflict(dir, 'file.bin', false)).toMatchObject({
      reason: 'existing-files',
      existingPath: `${payload}.aria2`,
    });
    expect(btOutputPaths(payload, true)).toEqual([payload]);
  });

  it('预留会阻止相同与重叠输出', async () => {
    const dir = await makeTempDir();
    const reservationId = reserveBtOutput({
      gid: 'gid-1',
      finalPath: path.join(dir, 'demo'),
      infoHash: 'a'.repeat(40),
      multiFile: true,
    });
    expect(hasReservedOutputOverlap([path.join(dir, 'demo')])).toBe(true);
    expect(hasReservedOutputOverlap([path.join(dir, 'demo', 'inner')])).toBe(
      true,
    );
    expect(hasReservedOutputOverlap([path.join(dir, 'other')])).toBe(false);
    expect(releaseBtOutputReservation(reservationId)).toBe(true);
    expect(hasReservedOutputOverlap([path.join(dir, 'demo')])).toBe(false);
  });

  it('任务消失后释放预留', () => {
    reserveBtOutput({
      gid: 'gid-1',
      finalPath: '/downloads/demo',
      infoHash: 'a'.repeat(40),
      multiFile: true,
    });
    releaseMissingBtOutputReservations(new Set(['gid-2']));
    expect(getBtOutputReservations()).toHaveLength(0);
  });

  it('预留可绑定真实 GID', () => {
    const id = reserveBtOutput({
      gid: 'pending:demo',
      finalPath: '/downloads/demo',
      infoHash: 'a'.repeat(40),
      multiFile: true,
    });
    attachBtOutputGid(id, 'gid-new');
    expect(getBtOutputReservations()[0].gid).toBe('gid-new');
  });
});

describe('assertNoBtStorageOperationOverlap', () => {
  it('与运行中 move 目录重叠时拒绝', async () => {
    const dir = await makeTempDir();
    const otherDir = await makeTempDir();
    mockRunningRecords = [
      {
        id: 'op-1',
        taskId: 'gid-1',
        mode: 'move',
        infoHash: 'a'.repeat(40),
        oldStatus: 'complete',
        sourceDir: dir,
        targetDir: path.join(dir, 'target'),
        sourceName: 'demo',
        targetName: 'demo',
        sourceRoot: path.join(dir, 'demo'),
        targetRoot: path.join(dir, 'target', 'demo'),
        files: [],
        taskOptions: {},
        phase: 'moving',
        state: 'running',
        newGid: '',
        resume: false,
        error: '',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    await expect(
      assertNoBtStorageOperationOverlap([path.join(dir, 'demo')]),
    ).rejects.toThrow('BT 存储操作');
    await expect(
      assertNoBtStorageOperationOverlap([otherDir]),
    ).resolves.toBeUndefined();
  });
});

describe('withBtOutputAdmission', () => {
  it('目录重叠时串行执行', async () => {
    const dir = await makeTempDir();
    const events: string[] = [];
    const first = withBtOutputAdmission([dir], async () => {
      events.push('first-start');
      await new Promise((resolve) => setTimeout(resolve, 20));
      events.push('first-end');
    });
    const second = withBtOutputAdmission([path.join(dir, 'child')], async () => {
      events.push('second-start');
    });
    await Promise.all([first, second]);
    expect(events).toEqual(['first-start', 'first-end', 'second-start']);
  });
});
