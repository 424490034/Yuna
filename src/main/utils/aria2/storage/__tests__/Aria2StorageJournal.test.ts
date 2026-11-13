import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import Aria2StorageJournal from '../Aria2StorageJournal';
import { aria2Logger } from '../../../logger';
import type {
  BtStorageJournalFile,
  BtStorageJournalRecord,
} from '../../types/btStorage';

/** 测试用文件条目 */
const sampleFiles: BtStorageJournalFile[] = [
  {
    relativePath: 'demo/file.bin',
    source: 'C:/old/demo/file.bin',
    target: 'C:/new/demo/file.bin',
    selected: true,
    padding: false,
  },
];

/**
 * 构造测试记录
 * @param overrides 覆盖字段
 * @returns journal 记录
 */
const makeRecord = (
  overrides: Partial<BtStorageJournalRecord> = {},
): BtStorageJournalRecord => ({
  id: 'op-1',
  taskId: 'gid-1',
  mode: 'move',
  infoHash: 'hash-1',
  oldStatus: 'active',
  sourceDir: 'C:/old',
  targetDir: 'C:/new',
  sourceName: 'demo',
  targetName: 'demo-moved',
  sourceRoot: 'C:/old/demo',
  targetRoot: 'C:/new/demo-moved',
  files: sampleFiles,
  taskOptions: { dir: 'C:/old' },
  phase: 'prepared',
  state: 'running',
  newGid: '',
  resume: true,
  error: '',
  createdAt: 100,
  updatedAt: 100,
  ...overrides,
});

describe('Aria2StorageJournal', () => {
  /** 临时目录 */
  let tempDir: string;
  /** 数据库路径 */
  let dbPath: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'aria2-storage-journal-'));
    dbPath = join(tempDir, 'storage-journal.db');
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('建表后可新增与读取记录', () => {
    const journal = new Aria2StorageJournal({ dbPath });
    journal.open();
    expect(journal.isOpen()).toBe(true);

    const record = makeRecord();
    journal.create(record);

    expect(journal.get(record.id)).toEqual(record);
    journal.close();
    expect(journal.isOpen()).toBe(false);
  });

  it('更新字段并自动刷新更新时间', () => {
    const journal = new Aria2StorageJournal({ dbPath });
    journal.open();
    journal.create(makeRecord({ updatedAt: 1 }));

    journal.update('op-1', {
      phase: 'moving',
      state: 'running',
      newGid: 'gid-2',
      error: 'warn',
    });

    const updated = journal.get('op-1');
    expect(updated?.phase).toBe('moving');
    expect(updated?.newGid).toBe('gid-2');
    expect(updated?.error).toBe('warn');
    expect(updated?.updatedAt).toBeGreaterThan(1);
    journal.close();
  });

  it('仅返回运行中记录并按创建时间升序', () => {
    const journal = new Aria2StorageJournal({ dbPath });
    journal.open();
    journal.create(makeRecord({ id: 'late', createdAt: 300, updatedAt: 300 }));
    journal.create(makeRecord({ id: 'early', createdAt: 100, updatedAt: 100 }));
    journal.create(
      makeRecord({
        id: 'done',
        state: 'success',
        phase: 'completed',
        createdAt: 200,
        updatedAt: 200,
      }),
    );

    expect(journal.listRunning().map((item) => item.id)).toEqual([
      'early',
      'late',
    ]);
    journal.close();
  });

  it('可删除指定记录', () => {
    const journal = new Aria2StorageJournal({ dbPath });
    journal.open();
    journal.create(makeRecord());

    journal.remove('op-1');
    expect(journal.get('op-1')).toBeUndefined();
    journal.close();
  });

  it('损坏 JSON 返回安全空值并记录警告', () => {
    const journal = new Aria2StorageJournal({ dbPath });
    journal.open();
    journal.create(makeRecord());
    journal.close();

    // 直接写入非法 JSON 模拟数据损坏
    const raw = new Database(dbPath);
    raw
      .prepare(
        `UPDATE aria2_bt_storage_journal
         SET files = ?, taskOptions = ?, verification = ?
         WHERE id = ?`,
      )
      .run('not-json', 'not-json', 'not-json', 'op-1');
    raw.close();

    journal.open();
    const warnSpy = jest.spyOn(aria2Logger, 'warn');
    const record = journal.get('op-1');
    expect(record?.files).toEqual([]);
    expect(record?.taskOptions).toEqual({});
    expect(record?.verification).toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
    journal.close();
  });

  it('清理终态超期记录但不删除运行中记录', () => {
    const journal = new Aria2StorageJournal({ dbPath });
    journal.open();
    journal.create(
      makeRecord({ id: 'running-old', createdAt: 1, updatedAt: 1 }),
    );
    journal.create(
      makeRecord({
        id: 'done-old',
        state: 'error',
        phase: 'failed',
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    journal.create(
      makeRecord({
        id: 'done-new',
        state: 'cancelled',
        phase: 'cancelled',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );

    journal.cleanup(1000);

    expect(journal.get('running-old')).toBeDefined();
    expect(journal.get('done-old')).toBeUndefined();
    expect(journal.get('done-new')).toBeDefined();
    journal.close();
  });

  it('关闭后可重新打开并读取记录', () => {
    const first = new Aria2StorageJournal({ dbPath });
    first.open();
    const record = makeRecord();
    first.create(record);
    first.close();

    const second = new Aria2StorageJournal({ dbPath });
    second.open();
    expect(second.get(record.id)).toEqual(record);
    second.close();
  });
});
