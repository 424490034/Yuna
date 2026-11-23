import {
  createBridgeTaskController,
  type BridgeTaskEngineClient,
} from '../bridgeTasks';
import type {
  MediaDownloader,
  MediaDownloadTask,
} from '../mediaDownloadTypes';

/** Build one aria2 task record */
const makeTask = (
  gid: string,
  status: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => ({
  gid,
  status,
  totalLength: '1000',
  completedLength: '250',
  downloadSpeed: '512',
  dir: 'C:/downloads',
  files: [{ path: 'C:/downloads/video.mp4' }],
  ...overrides,
});

/** 媒体任务固定标识 */
const MEDIA_TASK_ID = '6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f';

/** Build one media task snapshot */
const makeMediaTask = (
  overrides: Partial<MediaDownloadTask> = {},
): MediaDownloadTask => ({
  id: MEDIA_TASK_ID,
  url: 'https://media.example.com/master.m3u8',
  kind: 'hls',
  outputPath: 'C:/downloads/movie.mp4',
  filename: 'movie.mp4',
  status: 'downloading',
  downloadedBytes: 2048,
  speed: '1.5 MB/s',
  progress: '',
  progressPercent: 50,
  durationMs: 0,
  processedMs: 0,
  error: '',
  sourcePage: '',
  createdAt: 1,
  finishedAt: 0,
  ...overrides,
});

/** Create a fake media downloader */
const createMedia = (): jest.Mocked<MediaDownloader> => ({
  start: jest.fn(),
  list: jest.fn(() => []),
  get: jest.fn((_id: string) => undefined),
  cancel: jest.fn((_id: string) => true),
  pause: jest.fn((_id: string) => Promise.resolve(true)),
  resume: jest.fn((_id: string) => Promise.resolve(true)),
  retry: jest.fn((_id: string) => null),
  clearFinished: jest.fn(() => 0),
  listMergeSegments: jest.fn(async (_id: string) => []),
  mergeSegments: jest.fn(async (request) => ({
    taskId: request.id,
    outputPath: '',
    filename: '',
    segmentCount: 0,
    inputBytes: 0,
    outputBytes: 0,
    tasks: [],
  })),
  dispose: jest.fn(),
});

/** Create a fake engine client */
const createClient = (): jest.Mocked<BridgeTaskEngineClient> => ({
  fetchActiveTaskList: jest.fn(),
  fetchWaitingTaskList: jest.fn(),
  fetchStoppedTaskList: jest.fn(),
  pauseTask: jest.fn(),
  resumeTask: jest.fn(),
  removeTask: jest.fn(),
  removeTaskResult: jest.fn(),
});

describe('bridge task controller', () => {
  it('merges queues and normalizes task fields', async () => {
    const client = createClient();
    client.fetchActiveTaskList.mockResolvedValue([
      makeTask('aaa1', 'active'),
    ]);
    client.fetchWaitingTaskList.mockResolvedValue([
      makeTask('bbb2', 'waiting', {
        bittorrent: { info: { name: 'archive.iso' } },
      }),
    ]);
    client.fetchStoppedTaskList.mockResolvedValue([
      makeTask('ccc3', 'paused'),
      makeTask('ddd4', 'complete', {
        completedLength: '1000',
        downloadSpeed: '0',
      }),
    ]);
    const controller = createBridgeTaskController({ getClient: () => client });

    const result = await controller.list();

    expect(result.tasks.map((task) => task.id)).toEqual([
      'aaa1',
      'bbb2',
      'ccc3',
      'ddd4',
    ]);
    expect(result.tasks[0]).toMatchObject({
      name: 'video.mp4',
      status: 'downloading',
      bytesDone: 250,
      bytesTotal: 1000,
      speedBps: 512,
      progress: 0.25,
      dir: 'C:/downloads',
    });
    expect(result.tasks[1].name).toBe('archive.iso');
    expect(result.tasks[3]).toMatchObject({
      status: 'completed',
      progress: 1,
    });
  });

  it('filters by normalized status and caps the task count', async () => {
    const client = createClient();
    client.fetchActiveTaskList.mockResolvedValue([]);
    client.fetchWaitingTaskList.mockResolvedValue([]);
    client.fetchStoppedTaskList.mockResolvedValue([
      makeTask('aaa1', 'complete'),
      makeTask('bbb2', 'error'),
    ]);
    const controller = createBridgeTaskController({ getClient: () => client });

    const paused = await controller.list('paused');
    const failed = await controller.list('failed');

    expect(paused.tasks).toEqual([]);
    expect(failed.tasks).toHaveLength(1);
    expect(failed.tasks[0].status).toBe('failed');
  });

  it('returns an empty list without an engine client', async () => {
    const controller = createBridgeTaskController({ getClient: () => undefined });

    await expect(controller.list()).resolves.toEqual({ tasks: [] });
    await expect(controller.pause('aaa1')).rejects.toThrow('下载引擎尚未就绪');
  });

  it('delegates actions and validates task identifiers', async () => {
    const client = createClient();
    client.pauseTask.mockResolvedValue('OK');
    client.resumeTask.mockResolvedValue('OK');
    client.removeTask.mockResolvedValue('OK');
    const controller = createBridgeTaskController({ getClient: () => client });

    await controller.pause('aaa1');
    await controller.resume('bbb2');
    await controller.remove('ccc3');

    expect(client.pauseTask).toHaveBeenCalledWith({ gid: 'aaa1' });
    expect(client.resumeTask).toHaveBeenCalledWith({ gid: 'bbb2' });
    expect(client.removeTask).toHaveBeenCalledWith({ gid: 'ccc3' });
    await expect(controller.pause('../evil')).rejects.toThrow('任务标识不合法');
    await expect(controller.remove('')).rejects.toThrow('任务标识不合法');
  });

  it('falls back to removing finished task records', async () => {
    const client = createClient();
    client.removeTask.mockRejectedValue(new Error('GID is not found'));
    client.removeTaskResult.mockResolvedValue('OK');
    const controller = createBridgeTaskController({ getClient: () => client });

    await controller.remove('ddd4');

    expect(client.removeTaskResult).toHaveBeenCalledWith('ddd4');
  });

  it('merges media tasks with aria2 tasks', async () => {
    const client = createClient();
    client.fetchActiveTaskList.mockResolvedValue([makeTask('aaa1', 'active')]);
    client.fetchWaitingTaskList.mockResolvedValue([]);
    client.fetchStoppedTaskList.mockResolvedValue([]);
    const media = createMedia();
    media.list.mockReturnValue([makeMediaTask()]);
    const controller = createBridgeTaskController({
      getClient: () => client,
      getMediaDownloader: () => media,
    });

    const result = await controller.list();

    expect(result.tasks.map((task) => task.id)).toEqual([
      MEDIA_TASK_ID,
      'aaa1',
    ]);
    expect(result.tasks[0]).toMatchObject({
      name: 'movie.mp4',
      status: 'downloading',
      bytesDone: 2048,
      bytesTotal: 0,
      progress: 0.5,
      dir: 'C:/downloads',
    });
    expect(result.tasks[0].speedBps).toBeCloseTo(1.5 * 1024 * 1024);
  });

  it('lists media tasks when the aria2 engine is unavailable', async () => {
    const media = createMedia();
    media.list.mockReturnValue([
      makeMediaTask({ id: 'media-queued', status: 'queued' }),
      makeMediaTask({ id: 'media-cancelled', status: 'cancelled' }),
      makeMediaTask({
        id: 'media-completed',
        status: 'completed',
        progressPercent: 100,
      }),
      makeMediaTask({ id: 'media-failed', status: 'failed' }),
    ]);
    const controller = createBridgeTaskController({
      getClient: () => undefined,
      getMediaDownloader: () => media,
    });

    const all = await controller.list();
    const failed = await controller.list('failed');

    expect(all.tasks.map((task) => task.status)).toEqual([
      'queued',
      'removed',
      'completed',
      'failed',
    ]);
    expect(all.tasks[2].progress).toBe(1);
    expect(failed.tasks.map((task) => task.id)).toEqual(['media-failed']);
  });

  it('delegates media task actions by UUID without touching aria2', async () => {
    const client = createClient();
    const media = createMedia();
    media.get.mockReturnValue(makeMediaTask());
    const controller = createBridgeTaskController({
      getClient: () => client,
      getMediaDownloader: () => media,
    });

    await controller.pause(MEDIA_TASK_ID);
    await controller.resume(MEDIA_TASK_ID);
    await controller.remove(MEDIA_TASK_ID);

    expect(media.pause).toHaveBeenCalledWith(MEDIA_TASK_ID);
    expect(media.resume).toHaveBeenCalledWith(MEDIA_TASK_ID);
    expect(media.cancel).toHaveBeenCalledWith(MEDIA_TASK_ID);
    expect(client.pauseTask).not.toHaveBeenCalled();
    expect(client.resumeTask).not.toHaveBeenCalled();
    expect(client.removeTask).not.toHaveBeenCalled();
  });

  it('rejects unknown identifiers with a protocol error', async () => {
    const client = createClient();
    const media = createMedia();
    media.get.mockReturnValue(undefined);
    const controller = createBridgeTaskController({
      getClient: () => client,
      getMediaDownloader: () => media,
    });

    await expect(controller.pause('not-a-gid')).rejects.toMatchObject({
      name: 'BridgeError',
      statusCode: 400,
    });
    await expect(
      controller.remove('../../etc/passwd'),
    ).rejects.toThrow('任务标识不合法');
  });
});
