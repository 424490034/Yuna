import { getSharedMediaDownloader } from '../../../../../downloadBridge/mediaDownload';
import type { MediaDownloadTask } from '../../../../../downloadBridge/mediaDownload';
import {
  cancelMediaDownload,
  clearMediaDownloads,
  listMediaDownloads,
  pauseMediaDownload,
  resumeMediaDownload,
  retryMediaDownload,
} from '../index';

jest.mock('../../../../../downloadBridge/mediaDownload', () => ({
  getSharedMediaDownloader: jest.fn(),
}));

/** 下载器 mock */
const downloader = {
  list: jest.fn<MediaDownloadTask[], []>(),
  cancel: jest.fn<boolean, [string]>(),
  pause: jest.fn<Promise<boolean>, [string]>(),
  resume: jest.fn<Promise<boolean>, [string]>(),
  retry: jest.fn<MediaDownloadTask | null, [string]>(),
  clearFinished: jest.fn<number, []>(),
};

/** 获取 mock 下载器 */
const mockedGetDownloader = getSharedMediaDownloader as jest.Mock;

/** 任务样例 */
const createTask = (
  overrides: Partial<MediaDownloadTask> = {},
): MediaDownloadTask => ({
  id: 'media-1',
  url: 'https://cdn.example.com/master.m3u8',
  kind: 'hls',
  outputPath: '/downloads/video.mp4',
  filename: 'video.mp4',
  status: 'downloading',
  downloadedBytes: 1024,
  speed: '1.2x',
  progress: '500000',
  progressPercent: 25,
  durationMs: 2000,
  processedMs: 500,
  error: '',
  sourcePage: 'https://example.com/watch',
  createdAt: 1,
  finishedAt: 0,
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetDownloader.mockReturnValue(downloader);
  downloader.list.mockReturnValue([createTask()]);
  downloader.cancel.mockReturnValue(true);
  downloader.pause.mockResolvedValue(true);
  downloader.resume.mockResolvedValue(true);
  downloader.retry.mockReturnValue(createTask());
  downloader.clearFinished.mockReturnValue(1);
});

describe('媒体下载路由', () => {
  it('返回媒体任务列表', async () => {
    const result = await listMediaDownloads();
    expect(result.tasks).toHaveLength(1);
    expect(result.tasks[0].id).toBe('media-1');
  });

  it('取消任务并返回最新列表', async () => {
    const result = await cancelMediaDownload({
      requestBody: { body: { id: 'media-1' } },
    } as never);
    expect(downloader.cancel).toHaveBeenCalledWith('media-1');
    expect(result.ok).toBe(true);
    expect(result.tasks).toHaveLength(1);
  });

  it('retries a media task and returns the latest list', async () => {
    const result = await retryMediaDownload({
      requestBody: { body: { id: 'media-1' } },
    } as never);
    expect(downloader.retry).toHaveBeenCalledWith('media-1');
    expect(result.ok).toBe(true);
    expect(result.tasks).toHaveLength(1);
  });

  it('拒绝非法任务标识', async () => {
    await expect(
      cancelMediaDownload({
        requestBody: { body: { id: '' } },
      } as never),
    ).rejects.toThrow('媒体任务标识不合法');
    await expect(
      cancelMediaDownload({
        requestBody: { body: { id: 'x'.repeat(129) } },
      } as never),
    ).rejects.toThrow('媒体任务标识不合法');
  });

  it('任务不存在时返回失败状态', async () => {
    downloader.cancel.mockReturnValue(false);
    const result = await cancelMediaDownload({
      requestBody: { body: { id: 'missing' } },
    } as never);
    expect(result.ok).toBe(false);
  });

  it('暂停与恢复任务并返回最新列表', async () => {
    downloader.list.mockReturnValue([createTask({ status: 'paused' })]);
    const paused = await pauseMediaDownload({
      requestBody: { body: { id: 'media-1' } },
    } as never);
    expect(downloader.pause).toHaveBeenCalledWith('media-1');
    expect(paused.ok).toBe(true);
    expect(paused.tasks[0].status).toBe('paused');

    downloader.list.mockReturnValue([createTask({ status: 'downloading' })]);
    const resumed = await resumeMediaDownload({
      requestBody: { body: { id: 'media-1' } },
    } as never);
    expect(downloader.resume).toHaveBeenCalledWith('media-1');
    expect(resumed.ok).toBe(true);
    expect(resumed.tasks[0].status).toBe('downloading');
  });

  it('暂停与恢复拒绝非法任务标识', async () => {
    await expect(
      pauseMediaDownload({ requestBody: { body: { id: '' } } } as never),
    ).rejects.toThrow('媒体任务标识不合法');
    await expect(
      resumeMediaDownload({ requestBody: { body: { id: '' } } } as never),
    ).rejects.toThrow('媒体任务标识不合法');
  });

  it('清理已结束任务并返回最新列表', async () => {
    downloader.list.mockReturnValue([]);
    const result = await clearMediaDownloads();
    expect(downloader.clearFinished).toHaveBeenCalled();
    expect(result.cleared).toBe(1);
    expect(result.tasks).toEqual([]);
  });
});
