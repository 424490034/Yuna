/**
 * @jest-environment node
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { errorHandler } from '../middleware/errorHandler';
import { createMediaRouter } from '../routes/media';
import { MediaError } from '../core/media';
import type {
  MediaCreateInput,
  MediaFfmpegStatus,
  MediaService,
  MediaTask,
  MediaTaskQuery,
} from '../core/media';

/** 测试任务 */
const task: MediaTask = {
  id: 'task-1',
  ownerId: 'operator',
  url: 'https://cdn.example.com/movie.m3u8',
  kind: 'hls',
  dir: '/downloads',
  filename: 'movie.mp4',
  outputPath: '/downloads/movie.mp4',
  status: 'downloading',
  progress: 40,
  downloadedBytes: 100,
  totalBytes: 0,
  durationMs: 4000,
  segmentsTotal: 2,
  segmentsCompleted: 1,
  error: '',
  sourcePage: '',
  createdAt: 1,
  updatedAt: 2,
  completedAt: 0,
};

/**
 * 创建假媒体服务
 * @returns 服务与调用记录
 */
const createFakeService = () => {
  const create = jest.fn(
    async (_input: MediaCreateInput): Promise<MediaTask> => task,
  );
  const list = jest.fn((_query?: MediaTaskQuery): MediaTask[] => [task]);
  const get = jest.fn(
    (id: string): MediaTask | undefined => (id === 'missing' ? undefined : task),
  );
  const pause = jest.fn(
    async (id: string): Promise<MediaTask> =>
      ({ ...task, id, status: 'paused' }) as MediaTask,
  );
  const resume = jest.fn(
    async (id: string): Promise<MediaTask> =>
      ({ ...task, id, status: 'downloading' }) as MediaTask,
  );
  const cancel = jest.fn(
    async (id: string): Promise<MediaTask> =>
      ({ ...task, id, status: 'cancelled' }) as MediaTask,
  );
  const retry = jest.fn(
    async (id: string): Promise<MediaTask> =>
      ({ ...task, id, status: 'queued' }) as MediaTask,
  );
  const listMergeSegments = jest.fn(async () => []);
  const mergeSegments = jest.fn(
    async (id: string, input: { segments: string[]; filename?: string }) => ({
      taskId: id,
      outputPath: '/downloads/movie-merged.ts',
      filename: input.filename ?? 'movie-merged.ts',
      segmentCount: input.segments.length,
      inputBytes: 1,
      outputBytes: 1,
    }),
  );
  const ffmpegStatus = jest.fn(
    (): MediaFfmpegStatus => ({
      available: true,
      path: '/usr/bin/ffmpeg',
      source: 'system-path',
    }),
  );
  const service: MediaService = {
    create,
    list,
    get,
    pause,
    resume,
    cancel,
    retry,
    clearFinished: jest.fn(() => 2),
    listMergeSegments,
    mergeSegments,
    ffmpegStatus,
    waitForCompletion: jest.fn(async () => task),
    dispose: jest.fn(),
  };
  return {
    service,
    create,
    list,
    get,
    pause,
    ffmpegStatus,
    listMergeSegments,
    mergeSegments,
  };
};

/**
 * 发起 JSON 请求
 * @param port 端口
 * @param route 路由
 * @param method 方法
 * @param body 请求体
 * @returns 响应
 */
const requestJson = (
  port: number,
  route: string,
  method = 'GET',
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> | null }> =>
  new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method,
        headers: payload
          ? {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload),
            }
          : {},
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: Record<string, unknown> | null = null;
          if (raw) {
            try {
              parsed = JSON.parse(raw) as Record<string, unknown>;
            } catch {
              parsed = null;
            }
          }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });

describe('Headless 媒体路由', () => {
  let server: http.Server | null = null;
  let port = 0;
  const fake = createFakeService();

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createMediaRouter({ service: fake.service }));
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server?.listen(0, '127.0.0.1', () => resolve());
    });
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });

  it('创建、列表、详情与 FFmpeg 状态', async () => {
    const created = await requestJson(port, '/api/media', 'POST', {
      url: 'https://cdn.example.com/movie.m3u8',
      dir: '/downloads',
    });
    expect(created.status).toBe(202);
    expect(
      (created.body?.task as { id: string } | undefined)?.id,
    ).toBe('task-1');
    expect(fake.create).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://cdn.example.com/movie.m3u8',
        dir: '/downloads',
      }),
      undefined,
    );

    const listed = await requestJson(port, '/api/media?status=all&limit=10');
    expect(listed.status).toBe(200);
    expect(listed.body?.total).toBe(1);

    const detail = await requestJson(port, '/api/media/task-1');
    expect(detail.status).toBe(200);

    const ffmpeg = await requestJson(port, '/api/media/ffmpeg');
    expect(ffmpeg.status).toBe(200);
    expect(
      (ffmpeg.body?.ffmpeg as { available: boolean } | undefined)?.available,
    ).toBe(true);
  });

  it('暂停、恢复、取消、重试与清理', async () => {
    const paused = await requestJson(port, '/api/media/task-1/pause', 'POST');
    expect(paused.status).toBe(200);
    expect((paused.body?.task as { status: string }).status).toBe('paused');
    const resumed = await requestJson(port, '/api/media/task-1/resume', 'POST');
    expect(resumed.status).toBe(200);
    const cancelled = await requestJson(
      port,
      '/api/media/task-1/cancel',
      'POST',
    );
    expect(cancelled.status).toBe(200);
    const retried = await requestJson(port, '/api/media/task-1/retry', 'POST');
    expect(retried.status).toBe(200);
    const cleaned = await requestJson(port, '/api/media/clean', 'POST');
    expect(cleaned.status).toBe(200);
    expect(cleaned.body?.removed).toBe(2);
  });

  it('列出手动合并分片并按顺序提交合并', async () => {
    const listed = await requestJson(port, '/api/media/task-1/segments');
    expect(listed.status).toBe(200);
    expect(listed.body?.segments).toEqual([]);

    const merged = await requestJson(port, '/api/media/task-1/merge', 'POST', {
      segments: ['s2.ts', 's1.ts'],
      filename: 'custom.ts',
    });
    expect(merged.status).toBe(200);
    expect(fake.listMergeSegments).toHaveBeenCalledWith('task-1', undefined);
    expect(fake.mergeSegments).toHaveBeenCalledWith(
      'task-1',
      { segments: ['s2.ts', 's1.ts'], filename: 'custom.ts' },
      undefined,
    );
    expect(
      (merged.body?.merge as { filename: string } | undefined)?.filename,
    ).toBe('custom.ts');
  });

  it('返回明确错误码', async () => {
    const missing = await requestJson(port, '/api/media/missing');
    expect(missing.status).toBe(404);
    expect(
      (missing.body?.error as { code?: string } | undefined)?.code,
    ).toBe('MEDIA_TASK_NOT_FOUND');

    const invalid = await requestJson(port, '/api/media/bad_id/pause', 'POST');
    expect(invalid.status).toBe(400);
    expect(
      (invalid.body?.error as { code?: string } | undefined)?.code,
    ).toBe('INVALID_MEDIA_ID');

    fake.create.mockRejectedValueOnce(
      new MediaError(409, 'MEDIA_DUPLICATE', '相同媒体任务已存在'),
    );
    const duplicate = await requestJson(port, '/api/media', 'POST', {
      url: 'https://cdn.example.com/movie.m3u8',
    });
    expect(duplicate.status).toBe(409);
    expect(
      (duplicate.body?.error as { code?: string } | undefined)?.code,
    ).toBe('MEDIA_DUPLICATE');
  });
});
