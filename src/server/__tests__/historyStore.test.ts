/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { HistoryRecord } from '../core/history';
import type { TaskDto } from '../core/types';
import {
  FileHistoryStore,
  createHistoryStore,
} from '../history/historyStore';

/** 测试创建的存储实例 */
const stores: Array<ReturnType<typeof createHistoryStore>> = [];

/**
 * 创建并跟踪历史存储
 * @param filePath 历史文件路径
 * @param maxRecords 最大保留条数
 * @returns 历史存储
 */
const createStore = (filePath: string, maxRecords: number) => {
  const store = createHistoryStore(filePath, maxRecords);
  stores.push(store);
  return store;
};

/** 构造任务快照 */
const createTask = (gid: string): TaskDto => ({
  gid,
  status: 'complete',
  name: `${gid}.zip`,
  dir: '/downloads',
  totalLength: 100,
  completedLength: 100,
  downloadSpeed: 0,
  uploadSpeed: 0,
  progress: 100,
  connections: 0,
  isBt: false,
  errorCode: '',
  errorMessage: '',
  files: [],
});

/** 构造历史记录 */
const createRecord = (gid: string, recordedAt: number): HistoryRecord => ({
  task: createTask(gid),
  recordedAt,
});

describe('history store', () => {
  let root = '';
  let filePath = '';

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-history-'));
    filePath = path.join(root, 'data', 'server-history.json');
  });

  afterEach(async () => {
    stores.forEach((store) => store.close());
    stores.length = 0;
    await fs.rm(root, { recursive: true, force: true });
  });

  it('文件不存在时返回空历史', async () => {
    const store = createStore(filePath, 10);
    expect(await store.read()).toEqual([]);
  });

  it('写入后可读取历史记录', async () => {
    const store = createStore(filePath, 10);
    const records = [createRecord('a', 1), createRecord('b', 2)];
    await store.write(records);

    expect(await store.read()).toEqual(records);
    const raw = await fs.readFile(filePath, 'utf8');
    expect(JSON.parse(raw)).toEqual({ version: 1, tasks: records });
  });

  it('限制最大保留条数', async () => {
    const store = createStore(filePath, 2);
    await store.write([
      createRecord('a', 1),
      createRecord('b', 2),
      createRecord('c', 3),
    ]);

    expect((await store.read()).map((record) => record.task.gid)).toEqual([
      'a',
      'b',
    ]);
  });

  it('忽略非法 JSON 与非法记录', async () => {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, '{ not-json', 'utf8');
    const fileStore = new FileHistoryStore(filePath, 10);
    expect(await fileStore.read()).toEqual([]);

    await fs.writeFile(
      filePath,
      JSON.stringify({
        version: 1,
        tasks: [
          { task: { gid: 'a' }, recordedAt: 1 },
          createRecord('b', 2),
        ],
      }),
      'utf8',
    );
    expect((await fileStore.read()).map((record) => record.task.gid)).toEqual([
      'b',
    ]);
  });

  it('删除单条记录与清空历史', async () => {
    const store = createStore(filePath, 10);
    await store.write([createRecord('a', 1), createRecord('b', 2)]);

    await store.remove('a');
    expect((await store.read()).map((record) => record.task.gid)).toEqual([
      'b',
    ]);

    await store.clear();
    expect(await store.read()).toEqual([]);
  });
});
