/**
 * @jest-environment node
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonMediaTaskStore } from '../core/media';
import type { PersistedMediaTask } from '../core/media';
import { createMediaHarness } from './helpers/mediaHarness';

/** 构造持久化任务 */
const createPersistedTask = (
  root: string,
  id: string,
  status: PersistedMediaTask['status'],
  url = 'https://cdn.example.com/movie.m3u8',
  extra: Partial<PersistedMediaTask> = {},
): PersistedMediaTask => ({
  id,
  ownerId: 'operator',
  url,
  kind: 'hls',
  dir: root,
  filename: `${id}.mp4`,
  outputPath: join(root, `${id}.mp4`),
  status,
  progress: 30,
  downloadedBytes: 100,
  totalBytes: 0,
  durationMs: 4000,
  segmentsTotal: 2,
  segmentsCompleted: 1,
  error: '',
  sourcePage: '',
  createdAt: 1,
  updatedAt: 1,
  completedAt: 0,
  input: { url, dir: root },
  ...extra,
});

/**
 * 等待条件成立
 * @param check 条件函数
 * @param timeoutMs 超时时间
 */
const waitForCondition = async (
  check: () => boolean,
  timeoutMs = 2000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
};

describe('Headless 媒体任务崩溃恢复', () => {
  /** 临时目录 */
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'yuna-media-recovery-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('自动恢复中断任务并丢弃旧输出', async () => {
    const file = join(root, 'recover.json');
    const store = createJsonMediaTaskStore(file);
    const task = createPersistedTask(root, 'downloading', 'downloading');
    await writeFile(task.outputPath, 'stale-output');
    await store.save([task]);
    await store.flush?.();

    const harness = createMediaHarness(root, { store });
    await waitForCondition(
      () => harness.service.get(task.id)?.status === 'completed',
    );

    const recovered = harness.service.get(task.id);
    expect(recovered?.status).toBe('completed');
    expect(recovered?.interrupted).toBeUndefined();
    expect(await readFile(task.outputPath, 'utf8')).toBe('merged');
  });

  it('仅恢复未完成且非暂停任务', async () => {
    const file = join(root, 'filter.json');
    const store = createJsonMediaTaskStore(file);
    const tasks: PersistedMediaTask[] = [
      createPersistedTask(root, 'queued', 'queued'),
      createPersistedTask(
        root,
        'completed',
        'completed',
        'https://cdn.example.com/completed.m3u8',
        { progress: 100 },
      ),
      createPersistedTask(
        root,
        'failed',
        'failed',
        'https://cdn.example.com/failed.m3u8',
        { error: '网络中断', failureReason: 'media-network' },
      ),
      createPersistedTask(root, 'cancelled', 'cancelled'),
      createPersistedTask(root, 'paused', 'paused'),
    ];
    await store.save(tasks);
    await store.flush?.();

    const harness = createMediaHarness(root, { store });
    await waitForCondition(
      () => harness.service.get('queued')?.status === 'completed',
    );

    expect(harness.service.get('completed')?.status).toBe('completed');
    expect(harness.service.get('failed')?.status).toBe('failed');
    expect(harness.service.get('cancelled')?.status).toBe('cancelled');
    expect(harness.service.get('paused')?.status).toBe('paused');
    expect(harness.service.get('queued')?.status).toBe('completed');
  });

  it('恢复失败时记录明确错误', async () => {
    const file = join(root, 'failure.json');
    const store = createJsonMediaTaskStore(file);
    const task = createPersistedTask(
      root,
      'broken',
      'downloading',
      'https://cdn.example.com/broken.m3u8',
    );
    await store.save([task]);
    await store.flush?.();

    const harness = createMediaHarness(root, {
      store,
      resolvePlan: async (url: string) => {
        if (url.includes('broken')) {
          throw new Error('清单解析失败');
        }
        return {
          kind: 'hls',
          title: 'movie',
          durationMs: 4000,
          tracks: [],
        };
      },
    });
    await waitForCondition(() =>
      Boolean(
        harness.service.get(task.id)?.error.includes('清单解析失败'),
      ),
    );

    const failed = harness.service.get(task.id);
    expect(failed?.status).toBe('failed');
    expect(failed?.error).toContain('清单解析失败');
    expect(failed?.failureReason).toBe('media-network');
  });
});

