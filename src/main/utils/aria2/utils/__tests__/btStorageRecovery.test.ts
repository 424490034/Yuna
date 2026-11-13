import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BtStorageJournalRecord } from '../../types/btStorage';
import Aria2StorageJournal from '../../storage/Aria2StorageJournal';
import { buildSyntheticTorrent } from './helpers/torrentFactory';
import { createBtStorageRecoverer } from '../btStorageRecovery';
import type { BtStorageEngineClient } from '../btStorageEngine';

/** 临时目录列表 */
let tempDirs: string[] = [];

/** journal 列表 */
let journals: Aria2StorageJournal[] = [];

/** 创建临时目录 */
const makeTemp = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'bt-recovery-'));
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

/** 构造 journal 记录 */
const createRecord = (params: {
  sourceRoot: string;
  targetRoot: string;
  infoHash: string;
}): BtStorageJournalRecord => ({
  id: 'operation',
  taskId: 'old-gid',
  mode: 'move',
  infoHash: params.infoHash,
  oldStatus: 'complete',
  sourceDir: join(params.sourceRoot, '..'),
  targetDir: join(params.targetRoot, '..'),
  sourceName: 'file.bin',
  targetName: 'renamed.bin',
  sourceRoot: params.sourceRoot,
  targetRoot: params.targetRoot,
  files: [
    {
      relativePath: '',
      source: params.sourceRoot,
      target: params.targetRoot,
      selected: true,
      padding: false,
    },
  ],
  taskOptions: { 'seed-ratio': '1' },
  phase: 'moving',
  state: 'running',
  newGid: '',
  resume: false,
  error: '',
  createdAt: Date.now(),
  updatedAt: Date.now(),
});

/** 创建引擎客户端 */
const createClient = (params: {
  oldExists: boolean;
  newExists: boolean;
}) => {
  const client = {
    fetchTaskItem: jest.fn(async ({ gid }: { gid: string }) => {
      if (gid === 'old-gid' && params.oldExists) {
        return { gid };
      }
      if (gid === 'new-gid' && params.newExists) {
        return { gid };
      }
      throw new Error('not found');
    }),
    getOption: jest.fn(async () => ({})),
    fetchDownloadingTaskList: jest.fn(async () => []),
    forcePauseTask: jest.fn(async () => undefined),
    removeTask: jest.fn(async () => undefined),
    forceRemoveTask: jest.fn(async () => undefined),
    removeTaskResult: jest.fn(async () => undefined),
    addTorrent: jest.fn(async () => 'restored-gid'),
    resumeTask: jest.fn(async () => undefined),
  };
  return client;
};

describe('createBtStorageRecoverer', () => {
  it('新任务未建立时回滚文件并恢复旧任务', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'source', 'file.bin');
    const targetRoot = join(dir, 'target', 'renamed.bin');
    await mkdir(join(dir, 'source'), { recursive: true });
    await mkdir(join(dir, 'target'), { recursive: true });
    await writeFile(targetRoot, 'abcdefgh');
    const built = buildSyntheticTorrent({
      name: 'file.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['file.bin'], data: Buffer.from('abcdefgh') }],
    });
    const journal = openJournal(join(dir, 'journal.db'));
    journal.create(createRecord({ sourceRoot, targetRoot, infoHash: built.infoHash }));
    const client = createClient({ oldExists: false, newExists: false });
    const recover = createBtStorageRecoverer({
      getClient: () => client as unknown as BtStorageEngineClient,
      getTorrent: () => built.torrent,
      journal,
    });

    await recover();

    expect(await readFile(sourceRoot, 'utf8')).toBe('abcdefgh');
    await expect(readFile(targetRoot)).rejects.toThrow();
    expect(client.addTorrent).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          dir: join(dir, 'source'),
          'index-out': '1=file.bin',
        }),
      }),
    );
    expect(journal.listRunning()).toEqual([]);
  });

  it('新任务已建立时保留新位置并清理旧任务', async () => {
    const dir = await makeTemp();
    const sourceRoot = join(dir, 'source', 'file.bin');
    const targetRoot = join(dir, 'target', 'renamed.bin');
    const built = buildSyntheticTorrent({
      name: 'file.bin',
      pieceLength: 4,
      multiFile: false,
      files: [{ path: ['file.bin'], data: Buffer.from('abcdefgh') }],
    });
    const journal = openJournal(join(dir, 'journal.db'));
    const record = createRecord({
      sourceRoot,
      targetRoot,
      infoHash: built.infoHash,
    });
    record.newGid = 'new-gid';
    journal.create(record);
    const client = createClient({ oldExists: true, newExists: true });
    const recover = createBtStorageRecoverer({
      getClient: () => client as unknown as BtStorageEngineClient,
      getTorrent: () => built.torrent,
      journal,
    });

    await recover();

    expect(client.removeTaskResult).toHaveBeenCalledWith('old-gid');
    expect(client.addTorrent).not.toHaveBeenCalled();
    expect(journal.listRunning()).toEqual([]);
  });
});
