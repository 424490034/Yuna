import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createMediaTaskStore, parsePersistedMediaTasks } from '../mediaTaskStore';
import type { PersistedMediaDownloadTask } from '../mediaDownloadTypes';

/** 临时目录 */
let tempDir = '';
/** 存储文件路径 */
let storeFile = '';

/**
 * 构造持久化任务
 * @param id 任务标识
 * @returns 持久化任务
 */
const createTask = (id: string): PersistedMediaDownloadTask => ({
  id,
  url: 'https://cdn.example.com/master.m3u8',
  kind: 'hls',
  outputPath: path.join(tempDir, `${id}.mp4`),
  filename: `${id}.mp4`,
  status: 'completed',
  downloadedBytes: 1024,
  speed: '1.2x',
  progress: '100%',
  progressPercent: 100,
  durationMs: 2000,
  processedMs: 2000,
  error: '',
  sourcePage: 'https://example.com/watch',
  createdAt: 1,
  finishedAt: 2,
  request: {
    url: 'https://cdn.example.com/master.m3u8',
    dir: tempDir,
    filename: id,
  },
});

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-media-store-'));
  storeFile = path.join(tempDir, 'media-tasks.json');
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('媒体任务持久化', () => {
  it('原子写入后可完整加载', async () => {
    const store = createMediaTaskStore(storeFile);
    await store.save([createTask('a'), createTask('b')]);
    await store.flush();

    const restored = store.load();
    expect(restored).toHaveLength(2);
    expect(restored[0].id).toBe('a');
    expect(restored[0].request.dir).toBe(tempDir);
    expect(fs.existsSync(storeFile)).toBe(true);
  });

  it('损坏文件降级为空列表', () => {
    fs.writeFileSync(storeFile, '{not-json', 'utf8');
    const store = createMediaTaskStore(storeFile);
    expect(store.load()).toEqual([]);
  });

  it('过滤结构非法的任务', () => {
    const raw = JSON.stringify({
      version: 1,
      tasks: [createTask('good'), { id: 'bad' }],
    });
    const parsed = parsePersistedMediaTasks(raw);
    expect(parsed.map((task) => task.id)).toEqual(['good']);
  });

  it('连续写入按调用顺序串行落盘', async () => {
    const store = createMediaTaskStore(storeFile);
    const first = store.save([createTask('first')]);
    const second = store.save([createTask('second')]);
    await Promise.all([first, second]);

    const restored = store.load();
    expect(restored.map((task) => task.id)).toEqual(['second']);
  });
});
