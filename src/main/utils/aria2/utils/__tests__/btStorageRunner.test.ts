import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BtStorageRunner } from '../../types/btStorage';
import Aria2StorageJournal from '../../storage/Aria2StorageJournal';
import { buildSyntheticTorrent } from './helpers/torrentFactory';
import { createBtStorageRunner } from '../btStorageRunner';
import type { BtStorageEngineClient } from '../btStorageEngine';

/** 临时目录列表 */
let tempDirs: string[] = [];

/** journal 列表 */
let journals: Aria2StorageJournal[] = [];

/** 创建临时目录 */
const makeTemp = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'bt-runner-'));
  tempDirs.push(dir);
  return dir;
};

/** 创建并打开 journal */
const openJournal = (dbPath: string): Aria2StorageJournal => {
  const journal = new Aria2StorageJournal({ dbPath });
  journal.open();
  journals.push(journal);
  return journal;
};

afterEach(async () => {
  journals.forEach((journal) => journal.close());
  journals = [];
  await Promise.all(
    tempDirs.map((dir) => rm(dir, { recursive: true, force: true })),
  );
  tempDirs = [];
});

/** 创建测试任务信息 */
const createTask = (params: {
  source: string;
  infoHash: string;
  status?: string;
  completedLength?: string;
  totalLength?: string;
  dir?: string;
  files?: Array<{ path: string; selected: string }>;
  name?: string;
}) => ({
  gid: 'old-gid',
  status: params.status ?? 'complete',
  dir: params.dir ?? join(params.source, '..'),
  files: params.files ?? [{ path: params.source, selected: 'true' }],
  infoHash: params.infoHash,
  bittorrent: { info: { name: params.name ?? 'file.bin' } },
  completedLength: params.completedLength ?? '8',
  totalLength: params.totalLength ?? '8',
});

/** 创建引擎客户端 mock */
const createClient = (task: ReturnType<typeof createTask>) => {
  const client = {
    fetchTaskItem: jest.fn(async () => task),
    getOption: jest.fn(async () => ({
      dir: task.dir,
      'seed-ratio': '1',
    })),
    fetchDownloadingTaskList: jest.fn(async () => []),
    forcePauseTask: jest.fn(async () => undefined),
    removeTask: jest.fn(async () => undefined),
    forceRemoveTask: jest.fn(async () => undefined),
    removeTaskResult: jest.fn(async () => undefined),
    addTorrent: jest.fn(async () => 'new-gid'),
    resumeTask: jest.fn(async () => undefined),
  };
  return client;
};

/** 创建执行器 */
const createRunner = (params: {
  client: ReturnType<typeof createClient>;
  torrent: Buffer;
  journal: Aria2StorageJournal;
}): BtStorageRunner =>
  createBtStorageRunner({
    getClient: () =>
      params.client as unknown as BtStorageEngineClient,
    getTorrent: () => params.torrent,
    journal: params.journal,
  });

describe('createBtStorageRunner', () => {
  it('移动单文件并重命名后重建任务', async () => {
    const dir = await makeTemp();
    const sourceDir = join(dir, 'source');
    const targetDir = join(dir, 'target');
    await mkdir(sourceDir, { recursive: true });
    await mkdir(targetDir, { recursive: true });
    const source = join(sourceDir, 'file.bin');
    await writeFile(source, 'abcdefgh');
    const built = buildSyntheticTorrent({
      name: 'file.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['file.bin'], data: Buffer.from('abcdefgh') }],
    });
    const task = createTask({
      source,
      infoHash: built.infoHash,
    });
    const client = createClient(task);
    const journal = openJournal(join(dir, 'journal.db'));
    const update = jest.fn();
    const controller = new AbortController();
    const runner = createRunner({
      client,
      torrent: built.torrent,
      journal,
    });

    const result = await runner({
      request: {
        gid: 'old-gid',
        mode: 'move',
        directory: targetDir,
        name: 'renamed.bin',
        resume: false,
      },
      signal: controller.signal,
      update,
    });

    expect(result.path).toBe(join(targetDir, 'renamed.bin'));
    expect(await readFile(result.path, 'utf8')).toBe('abcdefgh');
    await expect(readFile(source)).rejects.toThrow();
    expect(client.addTorrent).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          dir: targetDir,
          'index-out': '1=renamed.bin',
          pause: 'false',
          'check-integrity': 'true',
        }),
      }),
    );
    expect(client.removeTaskResult).toHaveBeenCalledWith('old-gid');
    expect(journal.listRunning()).toEqual([]);
  });

  it('移动多文件任务并重命名任务根目录', async () => {
    const dir = await makeTemp();
    const sourceDir = join(dir, 'source');
    const sourceRoot = join(sourceDir, 'root');
    const targetDir = join(dir, 'target');
    await mkdir(sourceRoot, { recursive: true });
    await mkdir(targetDir, { recursive: true });
    const firstSource = join(sourceRoot, 'a.bin');
    const secondSource = join(sourceRoot, 'b.bin');
    await writeFile(firstSource, 'aaaa');
    await writeFile(secondSource, 'bbbb');
    const built = buildSyntheticTorrent({
      name: 'root',
      pieceLength: 4,
      multiFile: true,
      files: [
        { path: ['root', 'a.bin'], data: Buffer.from('aaaa') },
        { path: ['root', 'b.bin'], data: Buffer.from('bbbb') },
      ],
    });
    const task = createTask({
      source: firstSource,
      dir: sourceDir,
      name: 'root',
      infoHash: built.infoHash,
      files: [
        { path: firstSource, selected: 'true' },
        { path: secondSource, selected: 'true' },
      ],
    });
    const client = createClient(task);
    const journal = openJournal(join(dir, 'journal.db'));
    const runner = createRunner({
      client,
      torrent: built.torrent,
      journal,
    });

    const result = await runner({
      request: {
        gid: 'old-gid',
        mode: 'move',
        directory: targetDir,
        name: 'renamed-root',
        resume: false,
      },
      signal: new AbortController().signal,
      update: jest.fn(),
    });

    expect(result.path).toBe(join(targetDir, 'renamed-root'));
    expect(
      await readFile(join(targetDir, 'renamed-root', 'a.bin'), 'utf8'),
    ).toBe('aaaa');
    expect(
      await readFile(join(targetDir, 'renamed-root', 'b.bin'), 'utf8'),
    ).toBe('bbbb');
    await expect(lstat(sourceRoot)).rejects.toThrow();
    expect(client.addTorrent).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          dir: targetDir,
          'index-out': `1=${join('renamed-root', 'a.bin')}\n2=${join(
            'renamed-root',
            'b.bin',
          )}`,
          pause: 'false',
          'check-integrity': 'true',
        }),
      }),
    );
    expect(client.forcePauseTask).toHaveBeenCalledWith({ gid: 'new-gid' });
  });

  it('定位文件只校验目标并重新绑定任务', async () => {
    const dir = await makeTemp();
    const sourceDir = join(dir, 'source');
    const targetDir = join(dir, 'target');
    await mkdir(sourceDir, { recursive: true });
    await mkdir(targetDir, { recursive: true });
    const source = join(sourceDir, 'file.bin');
    const target = join(targetDir, 'renamed.bin');
    await writeFile(source, 'abcdefgh');
    await writeFile(target, 'abcdefgh');
    const built = buildSyntheticTorrent({
      name: 'file.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['file.bin'], data: Buffer.from('abcdefgh') }],
    });
    const task = createTask({ source, infoHash: built.infoHash });
    const client = createClient(task);
    const journal = openJournal(join(dir, 'journal.db'));
    const runner = createRunner({
      client,
      torrent: built.torrent,
      journal,
    });

    const result = await runner({
      request: {
        gid: 'old-gid',
        mode: 'locate',
        directory: targetDir,
        name: 'renamed.bin',
        resume: false,
      },
      signal: new AbortController().signal,
      update: jest.fn(),
    });

    expect(result.path).toBe(target);
    expect(await readFile(source, 'utf8')).toBe('abcdefgh');
    expect(await readFile(target, 'utf8')).toBe('abcdefgh');
    expect(client.addTorrent).toHaveBeenCalled();
    expect(client.removeTaskResult).toHaveBeenCalledWith('old-gid');
  });

  it('新增任务失败时回滚文件并保留旧任务', async () => {
    const dir = await makeTemp();
    const sourceDir = join(dir, 'source');
    const targetDir = join(dir, 'target');
    await mkdir(sourceDir, { recursive: true });
    await mkdir(targetDir, { recursive: true });
    const source = join(sourceDir, 'file.bin');
    await writeFile(source, 'abcdefgh');
    const built = buildSyntheticTorrent({
      name: 'file.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['file.bin'], data: Buffer.from('abcdefgh') }],
    });
    const task = createTask({ source, infoHash: built.infoHash });
    const client = createClient(task);
    client.addTorrent.mockRejectedValue(new Error('engine offline'));
    const journal = openJournal(join(dir, 'journal.db'));
    const runner = createRunner({
      client,
      torrent: built.torrent,
      journal,
    });

    await expect(
      runner({
        request: {
          gid: 'old-gid',
          mode: 'move',
          directory: targetDir,
          name: 'renamed.bin',
          resume: false,
        },
        signal: new AbortController().signal,
        update: jest.fn(),
      }),
    ).rejects.toThrow('engine offline');

    expect(await readFile(source, 'utf8')).toBe('abcdefgh');
    await expect(readFile(join(targetDir, 'renamed.bin'))).rejects.toThrow();
    expect(client.removeTaskResult).not.toHaveBeenCalled();
    expect(journal.listRunning()).toEqual([]);
  });

  it('校验失败时不搬移也不移除旧任务', async () => {
    const dir = await makeTemp();
    const sourceDir = join(dir, 'source');
    const targetDir = join(dir, 'target');
    await mkdir(sourceDir, { recursive: true });
    await mkdir(targetDir, { recursive: true });
    const source = join(sourceDir, 'file.bin');
    await writeFile(source, 'broken');
    const built = buildSyntheticTorrent({
      name: 'file.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['file.bin'], data: Buffer.from('abcdefgh') }],
    });
    const task = createTask({ source, infoHash: built.infoHash });
    const client = createClient(task);
    const journal = openJournal(join(dir, 'journal.db'));
    const runner = createRunner({
      client,
      torrent: built.torrent,
      journal,
    });

    await expect(
      runner({
        request: {
          gid: 'old-gid',
          mode: 'move',
          directory: targetDir,
          name: 'renamed.bin',
          resume: false,
        },
        signal: new AbortController().signal,
        update: jest.fn(),
      }),
    ).rejects.toThrow('文件校验未通过');

    expect(await readFile(source, 'utf8')).toBe('broken');
    expect(client.addTorrent).not.toHaveBeenCalled();
    expect(client.removeTaskResult).not.toHaveBeenCalled();
  });
});

