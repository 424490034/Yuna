/**
 * @jest-environment node
 */
import { existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Aria2RpcError } from '../core/aria2RpcClient';
import type { Aria2TaskRaw } from '../core/taskMapper';
import type { BtStorageJournalRecord } from '../core/btStorage/types';
import { createAria2StorageEngine } from '../core/btStorage/engine';
import { createStorageJournal } from '../core/btStorage/journal';
import { createStorageService } from '../core/btStorage/service';
import {
  createPersistentTorrentStore,
  type PersistentTorrentStore,
} from '../core/btStorage/torrentStore';
import { createTaskVerificationStore } from '../core/btStorage/verificationStore';
import { buildSyntheticTorrent } from '../../main/utils/aria2/utils/__tests__/helpers/torrentFactory';
import { createFakeRpc } from './helpers/fakeRpc';

/** 原任务 GID */
const OLD_GID = '0123456789abcdef';
/** 新任务 GID */
const NEW_GID = 'fedcba9876543210';

/** 等待毫秒 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** 合成种子 */
const built = buildSyntheticTorrent({
  name: 'file.bin',
  pieceLength: 4,
  multiFile: false,
  files: [{ path: ['file.bin'], data: Buffer.from('abcdefgh') }],
});

/** 任务夹具 */
const createTask = (sourceDir: string, sourceFile: string): Aria2TaskRaw =>
  ({
    gid: OLD_GID,
    status: 'complete',
    dir: sourceDir,
    infoHash: built.infoHash,
    bittorrent: { info: { name: 'file.bin' } },
    completedLength: '8',
    totalLength: '8',
    files: [
      {
        index: '1',
        path: sourceFile,
        length: '8',
        completedLength: '8',
        selected: 'true',
        uris: [],
      },
    ],
  }) as Aria2TaskRaw;

/**
 * 等待操作进入终态
 * @param service 存储服务
 * @param operationId 操作标识
 * @returns 终态快照
 */
const waitForOperation = async (
  service: ReturnType<typeof createStorageService>,
  operationId: string,
) => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const snapshot = service.get(OLD_GID, operationId);
    if (snapshot && snapshot.state !== 'running') {
      return snapshot;
    }
    await delay(20);
  }
  throw new Error('存储操作未在预期时间内结束');
};

/** 测试环境 */
interface Fixture {
  /** 临时根目录 */
  root: string;
  /** 源目录 */
  sourceDir: string;
  /** 目标目录 */
  targetDir: string;
  /** 源文件 */
  sourceFile: string;
  /** 种子存储 */
  store: PersistentTorrentStore;
}

/**
 * 准备文件环境
 * @returns 测试环境
 */
const createFixture = async (): Promise<Fixture> => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'yuna-storage-'));
  const sourceDir = path.join(root, 'source');
  const targetDir = path.join(root, 'target');
  await mkdir(sourceDir, { recursive: true });
  await mkdir(targetDir, { recursive: true });
  const sourceFile = path.join(sourceDir, 'file.bin');
  await writeFile(sourceFile, 'abcdefgh');
  const store = createPersistentTorrentStore({ dataDir: path.join(root, 'data') });
  store.save(built.infoHash, built.torrent.toString('base64'));
  return { root, sourceDir, targetDir, sourceFile, store };
};

/**
 * 创建存储服务
 * @param fixture 测试环境
 * @param fake 假 RPC
 * @returns 服务与 journal
 */
const createService = (
  fixture: Fixture,
  fake: ReturnType<typeof createFakeRpc>,
) => {
  const journal = createStorageJournal({
    filePath: path.join(fixture.root, 'data', 'storage-journal.json'),
  });
  const verificationStore = createTaskVerificationStore({
    filePath: path.join(fixture.root, 'data', 'bt-verification.json'),
  });
  const service = createStorageService({
    engine: createAria2StorageEngine(fake.rpc),
    torrentStore: fixture.store,
    policy: { defaultDir: fixture.root, allowedDirs: [fixture.root] },
    journal,
    verificationStore,
    retentionMs: 20,
  });
  return { service, journal, verificationStore };
};

/** 创建移动任务假 RPC */
const createMoveRpc = (
  fixture: Fixture,
  task: Aria2TaskRaw,
) => {
  const fake = createFakeRpc();
  fake.tellStatus.mockImplementation(async (gid: string) => {
    if (gid === NEW_GID) {
      return {
        ...task,
        gid: NEW_GID,
        dir: fixture.targetDir,
        status: 'active',
      };
    }
    if (gid === OLD_GID) {
      return task;
    }
    throw new Aria2RpcError('GID is not found');
  });
  fake.tellActive.mockResolvedValue([]);
  fake.tellWaiting.mockResolvedValue([]);
  fake.getOption.mockResolvedValue({ dir: fixture.sourceDir, 'seed-ratio': '1' });
  fake.addTorrent.mockResolvedValue(NEW_GID);
  return fake;
};

describe('BT 存储操作服务', () => {
  let fixture: Fixture | null = null;

  afterEach(async () => {
    if (fixture) {
      await rm(fixture.root, { recursive: true, force: true });
      fixture = null;
    }
  });

  it('移动完成后新任务生效且源文件消失', async () => {
    fixture = await createFixture();
    const task = createTask(fixture.sourceDir, fixture.sourceFile);
    const fake = createMoveRpc(fixture, task);
    const { service, journal } = createService(fixture, fake);
    try {
      const started = await service.start({
        gid: OLD_GID,
        mode: 'move',
        directory: fixture.targetDir,
        resume: false,
      });
      const snapshot = await waitForOperation(service, started.operationId);
      const targetFile = path.join(fixture.targetDir, 'file.bin');
      expect(snapshot.state).toBe('success');
      expect(snapshot.phase).toBe('completed');
      expect(snapshot.newGid).toBe(NEW_GID);
      expect(await readFile(targetFile, 'utf8')).toBe('abcdefgh');
      expect(existsSync(fixture.sourceFile)).toBe(false);
      expect(fake.addTorrent).toHaveBeenCalledTimes(1);
      expect(fake.addTorrent.mock.calls[0][2]).toMatchObject({
        dir: fixture.targetDir,
        'check-integrity': 'true',
      });
      expect(fake.removeDownloadResult).toHaveBeenCalledWith(OLD_GID);
      expect(journal.listRunning()).toHaveLength(0);
    } finally {
      service.dispose();
    }
  });

  it('定位模式复用目标文件并重建任务', async () => {
    fixture = await createFixture();
    const targetFile = path.join(fixture.targetDir, 'file.bin');
    await copyFile(fixture.sourceFile, targetFile);
    const task = createTask(fixture.sourceDir, fixture.sourceFile);
    const fake = createMoveRpc(fixture, task);
    const { service } = createService(fixture, fake);
    try {
      const started = await service.start({
        gid: OLD_GID,
        mode: 'locate',
        directory: fixture.targetDir,
        resume: false,
      });
      const snapshot = await waitForOperation(service, started.operationId);
      expect(snapshot.state).toBe('success');
      expect(snapshot.path).toBe(targetFile);
      expect(await readFile(targetFile, 'utf8')).toBe('abcdefgh');
      expect(await readFile(fixture.sourceFile, 'utf8')).toBe('abcdefgh');
      expect(fake.addTorrent.mock.calls[0][2]).toMatchObject({
        dir: fixture.targetDir,
      });
    } finally {
      service.dispose();
    }
  });

  it('重新校验不重建任务', async () => {
    fixture = await createFixture();
    const task = createTask(fixture.sourceDir, fixture.sourceFile);
    const fake = createMoveRpc(fixture, task);
    const { service } = createService(fixture, fake);
    try {
      const started = await service.start({ gid: OLD_GID, mode: 'recheck' });
      const snapshot = await waitForOperation(service, started.operationId);
      expect(snapshot.state).toBe('success');
      expect(snapshot.path).toBe(fixture.sourceFile);
      expect(snapshot.verification?.complete).toBe(true);
      expect(fake.addTorrent).not.toHaveBeenCalled();
      expect(await readFile(fixture.sourceFile, 'utf8')).toBe('abcdefgh');
      expect(service.getVerification(OLD_GID)).toMatchObject({
        state: 'success',
        complete: true,
        totalPieces: 2,
      });
      const reloaded = createTaskVerificationStore({
        filePath: path.join(fixture.root, 'data', 'bt-verification.json'),
      });
      expect(reloaded.get(OLD_GID)).toMatchObject({
        state: 'success',
        complete: true,
      });
    } finally {
      service.dispose();
    }
  });

  it('重新校验失败时保留文件并持久化错误结果', async () => {
    fixture = await createFixture();
    await writeFile(fixture.sourceFile, 'xxxxxxxx');
    const task = createTask(fixture.sourceDir, fixture.sourceFile);
    const fake = createMoveRpc(fixture, task);
    const { service } = createService(fixture, fake);
    try {
      const started = await service.start({ gid: OLD_GID, mode: 'recheck' });
      const snapshot = await waitForOperation(service, started.operationId);
      expect(snapshot.state).toBe('error');
      expect(snapshot.verification?.complete).toBe(false);
      expect(snapshot.verification?.invalidFiles).toContain('file.bin');
      expect(await readFile(fixture.sourceFile, 'utf8')).toBe('xxxxxxxx');
      expect(service.getVerification(OLD_GID)).toMatchObject({
        state: 'error',
        complete: false,
      });
      expect(fake.addTorrent).not.toHaveBeenCalled();
    } finally {
      service.dispose();
    }
  });

  it('跳过文件缺失不落盘且不视为校验失败', async () => {
    fixture = await createFixture();
    const multi = buildSyntheticTorrent({
      name: 'root',
      pieceLength: 4,
      multiFile: true,
      files: [
        { path: ['root', 'a.bin'], data: Buffer.from('abcd') },
        { path: ['root', 'b.bin'], data: Buffer.from('efgh') },
      ],
    });
    const sourceRoot = path.join(fixture.sourceDir, 'root');
    await mkdir(sourceRoot, { recursive: true });
    const firstFile = path.join(sourceRoot, 'a.bin');
    const skippedFile = path.join(sourceRoot, 'b.bin');
    await writeFile(firstFile, 'abcd');
    fixture.store.save(multi.infoHash, multi.torrent.toString('base64'));
    const task: Aria2TaskRaw = {
      gid: OLD_GID,
      status: 'complete',
      dir: fixture.sourceDir,
      infoHash: multi.infoHash,
      bittorrent: { info: { name: 'root' } },
      completedLength: '4',
      totalLength: '8',
      files: [
        {
          index: '1',
          path: firstFile,
          length: '4',
          completedLength: '4',
          selected: 'true',
          uris: [],
        },
        {
          index: '2',
          path: skippedFile,
          length: '4',
          completedLength: '0',
          selected: 'false',
          uris: [],
        },
      ],
    };
    const fake = createMoveRpc(fixture, task);
    const { service } = createService(fixture, fake);
    try {
      const started = await service.start({ gid: OLD_GID, mode: 'recheck' });
      const snapshot = await waitForOperation(service, started.operationId);
      expect(snapshot.state).toBe('success');
      expect(snapshot.verification?.complete).toBe(true);
      expect(snapshot.verification?.missingFiles).toEqual([]);
      expect(snapshot.verification?.totalPieces).toBe(1);
      expect(existsSync(skippedFile)).toBe(false);
    } finally {
      service.dispose();
    }
  });

  it('任务状态不支持时拒绝重新校验', async () => {
    fixture = await createFixture();
    const task = {
      ...createTask(fixture.sourceDir, fixture.sourceFile),
      status: 'active',
      completedLength: '1',
      totalLength: '8',
    };
    const fake = createMoveRpc(fixture, task);
    const { service } = createService(fixture, fake);
    try {
      await expect(
        service.start({ gid: OLD_GID, mode: 'recheck' }),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'STORAGE_UNSUPPORTED_STATUS',
      });
    } finally {
      service.dispose();
    }
  });

  it('引擎失败时回滚文件并记录错误', async () => {
    fixture = await createFixture();
    const task = createTask(fixture.sourceDir, fixture.sourceFile);
    const fake = createMoveRpc(fixture, task);
    fake.addTorrent.mockRejectedValue(new Error('engine boom'));
    const { service } = createService(fixture, fake);
    try {
      const started = await service.start({
        gid: OLD_GID,
        mode: 'move',
        directory: fixture.targetDir,
        resume: false,
      });
      const snapshot = await waitForOperation(service, started.operationId);
      expect(snapshot.state).toBe('error');
      expect(snapshot.error).toContain('engine boom');
      expect(await readFile(fixture.sourceFile, 'utf8')).toBe('abcdefgh');
      expect(existsSync(path.join(fixture.targetDir, 'file.bin'))).toBe(false);
    } finally {
      service.dispose();
    }
  });

  it('拒绝非法目标目录与非 BT 任务', async () => {
    fixture = await createFixture();
    const task = createTask(fixture.sourceDir, fixture.sourceFile);
    const fake = createMoveRpc(fixture, task);
    const { service } = createService(fixture, fake);
    try {
      await expect(
        service.start({ gid: OLD_GID, mode: 'move' }),
      ).rejects.toMatchObject({
        statusCode: 400,
        code: 'STORAGE_TARGET_REQUIRED',
      });
      const outside = await mkdtemp(path.join(os.tmpdir(), 'yuna-outside-'));
      try {
        await expect(
          service.start({ gid: OLD_GID, mode: 'move', directory: outside }),
        ).rejects.toMatchObject({
          statusCode: 400,
          code: 'DIRECTORY_NOT_ALLOWED',
        });
      } finally {
        await rm(outside, { recursive: true, force: true });
      }

      const nonBt = { ...task, infoHash: '', bittorrent: undefined };
      fake.tellStatus.mockResolvedValue(nonBt);
      await expect(
        service.start({
          gid: OLD_GID,
          mode: 'recheck',
        }),
      ).rejects.toMatchObject({ statusCode: 400, code: 'STORAGE_NOT_BT_TASK' });
    } finally {
      service.dispose();
    }
  });

  it('同一任务只允许一个运行中操作', async () => {
    fixture = await createFixture();
    const task = createTask(fixture.sourceDir, fixture.sourceFile);
    const fake = createMoveRpc(fixture, task);
    let resolveAdd: (gid: string) => void = () => undefined;
    fake.addTorrent.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveAdd = resolve;
        }),
    );
    const { service } = createService(fixture, fake);
    try {
      const started = await service.start({
        gid: OLD_GID,
        mode: 'move',
        directory: fixture.targetDir,
        resume: false,
      });
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (fake.addTorrent.mock.calls.length > 0) {
          break;
        }
        await delay(20);
      }
      await expect(
        service.start({
          gid: OLD_GID,
          mode: 'move',
          directory: fixture.targetDir,
          resume: false,
        }),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'STORAGE_OPERATION_CONFLICT',
      });
      resolveAdd(NEW_GID);
      const snapshot = await waitForOperation(service, started.operationId);
      expect(snapshot.state).toBe('success');
    } finally {
      service.dispose();
    }
  });
});

describe('BT 存储 journal 恢复', () => {
  it('恢复中断的移动并重建缺失任务', async () => {
    const fixture = await createFixture();
    const targetFile = path.join(fixture.targetDir, 'file.bin');
    await mkdir(path.dirname(targetFile), { recursive: true });
    await writeFile(targetFile, 'abcdefgh');
    await rm(fixture.sourceFile, { force: true });

    const journalPath = path.join(fixture.root, 'data', 'storage-journal.json');
    const now = Date.now();
    const record: BtStorageJournalRecord = {
      id: 'recover-op',
      taskId: OLD_GID,
      mode: 'move',
      infoHash: built.infoHash,
      oldStatus: 'complete',
      sourceDir: fixture.sourceDir,
      targetDir: fixture.targetDir,
      sourceName: 'file.bin',
      targetName: 'file.bin',
      sourceRoot: fixture.sourceFile,
      targetRoot: targetFile,
      files: [
        {
          relativePath: '',
          source: fixture.sourceFile,
          target: targetFile,
          selected: true,
          padding: false,
        },
      ],
      taskOptions: { dir: fixture.sourceDir },
      phase: 'moving',
      state: 'running',
      newGid: '',
      resume: true,
      error: '',
      createdAt: now,
      updatedAt: now,
    };
    const writer = createStorageJournal({ filePath: journalPath });
    writer.create(record);

    const fake = createFakeRpc();
    fake.tellStatus.mockRejectedValue(new Aria2RpcError('GID is not found'));
    fake.addTorrent.mockResolvedValue('restored-gid');
    const journal = createStorageJournal({ filePath: journalPath });
    const service = createStorageService({
      engine: createAria2StorageEngine(fake.rpc),
      torrentStore: fixture.store,
      policy: { defaultDir: fixture.root, allowedDirs: [fixture.root] },
      journal,
    });
    try {
      await service.recoverInterrupted();
      expect(await readFile(fixture.sourceFile, 'utf8')).toBe('abcdefgh');
      expect(existsSync(targetFile)).toBe(false);
      expect(fake.addTorrent).toHaveBeenCalledTimes(1);
      expect(fake.addTorrent.mock.calls[0][2]).toMatchObject({
        dir: fixture.sourceDir,
      });
      expect(fake.unpause).toHaveBeenCalledWith(OLD_GID);
      expect(journal.listRunning()).toHaveLength(0);
    } finally {
      service.dispose();
      await rm(fixture.root, { recursive: true, force: true });
    }
  });
});
