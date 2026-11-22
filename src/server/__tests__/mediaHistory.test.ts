/**
 * @jest-environment node
 */
import { persistMediaTerminal, toMediaHistoryTask } from '../core/media';
import type { MediaTask } from '../core/media';
import { buildTaskTerminalNotification } from '../notice/policy';

/**
 * 构造媒体任务测试数据
 * @param patch 覆盖字段
 * @returns 媒体任务
 */
const createTask = (patch: Partial<MediaTask> = {}): MediaTask => ({
  id: 'abc123',
  ownerId: 'owner',
  url: 'https://example.com/video.m3u8',
  kind: 'hls',
  dir: '/downloads',
  filename: 'video.mp4',
  outputPath: '/downloads/video.mp4',
  status: 'completed',
  progress: 100,
  downloadedBytes: 2048,
  totalBytes: 2048,
  durationMs: 1000,
  segmentsTotal: 2,
  segmentsCompleted: 2,
  error: '',
  sourcePage: '',
  createdAt: 1,
  updatedAt: 2,
  completedAt: 3,
  ...patch,
});

describe('媒体任务历史转换', () => {
  it('已完成任务转换为稳定 GID 的完成记录', () => {
    const dto = toMediaHistoryTask(createTask());

    expect(dto).toMatchObject({
      gid: 'media:abc123',
      status: 'complete',
      name: 'video.mp4',
      dir: '/downloads',
      totalLength: 2048,
      completedLength: 2048,
      isBt: false,
      errorCode: '',
      errorMessage: '',
    });
    expect(dto?.files[0]?.path).toBe('/downloads/video.mp4');
    expect(dto?.files[0]?.uris).toEqual(['https://example.com/video.m3u8']);
  });

  it('失败任务转换为带错误信息的错误记录', () => {
    const dto = toMediaHistoryTask(
      createTask({
        status: 'failed',
        error: '合并失败',
        failureReason: 'media-ffmpeg',
        outputPath: '',
      }),
    );

    expect(dto).toMatchObject({
      gid: 'media:abc123',
      status: 'error',
      errorCode: 'media-ffmpeg',
      errorMessage: '合并失败',
    });
    expect(dto?.files).toEqual([]);
  });

  it('取消与进行中的任务不进入历史', () => {
    expect(toMediaHistoryTask(createTask({ status: 'cancelled' }))).toBeNull();
    expect(toMediaHistoryTask(createTask({ status: 'downloading' }))).toBeNull();
  });

  it('媒体终态先写历史成功后再发送通知', async () => {
    const order: string[] = [];
    await persistMediaTerminal(
      {
        recordHistory: async () => {
          order.push('history');
        },
        emitNotification: async () => {
          order.push('notice');
          return null;
        },
      },
      createTask(),
    );

    expect(order).toEqual(['history', 'notice']);
  });

  it('历史写入失败时不发送终态通知', async () => {
    const emitNotification = jest.fn(async () => null);
    await expect(
      persistMediaTerminal(
        {
          recordHistory: async () => {
            throw new Error('history failed');
          },
          emitNotification,
        },
        createTask(),
      ),
    ).rejects.toThrow('history failed');
    expect(emitNotification).not.toHaveBeenCalled();
  });

  it('media terminal tasks build task notifications', () => {
    const complete = toMediaHistoryTask(createTask());
    const failed = toMediaHistoryTask(
      createTask({ status: 'failed', failureReason: 'media-ffmpeg' }),
    );

    expect(complete && buildTaskTerminalNotification(complete)).toMatchObject({
      category: 'task-complete',
      severity: 'info',
      gid: 'media:abc123',
    });
    expect(failed && buildTaskTerminalNotification(failed)).toMatchObject({
      category: 'task-error',
      severity: 'error',
      gid: 'media:abc123',
    });
  });
});
