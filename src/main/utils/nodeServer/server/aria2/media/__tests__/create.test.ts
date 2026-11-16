import path from 'node:path';
import { getSharedMediaDownloader } from '../../../../../downloadBridge/mediaDownload';
import type { MediaDownloadTask } from '../../../../../downloadBridge/mediaDownload';
import { BridgeError } from '../../../../../downloadBridge/errors';
import { getFfmpegPath } from '../../../../../node/ffmpeg';
import { createMediaDownload } from '../create';

jest.mock('../../../../../downloadBridge/mediaDownload', () => ({
  getSharedMediaDownloader: jest.fn(),
}));

jest.mock('../../../../../node/ffmpeg', () => ({
  getFfmpegPath: jest.fn(),
}));

/** 下载器 mock */
const downloader = {
  list: jest.fn<MediaDownloadTask[], []>(),
  start: jest.fn<Promise<MediaDownloadTask>, [unknown]>(),
};

/** 读取 mock 下载器 */
const mockedGetDownloader = getSharedMediaDownloader as jest.Mock;

/** 读取 mock FFmpeg 检测 */
const mockedGetFfmpegPath = getFfmpegPath as jest.Mock;

/** 创建任务快照 */
const createTask = (
  overrides: Partial<MediaDownloadTask> = {},
): MediaDownloadTask => ({
  id: 'media-1',
  url: 'https://cdn.example.com/master.m3u8',
  kind: 'hls',
  outputPath: path.join('C:/downloads', 'video.mp4'),
  filename: 'video.mp4',
  status: 'queued',
  downloadedBytes: 0,
  speed: '',
  progress: '',
  progressPercent: null,
  durationMs: 0,
  processedMs: 0,
  error: '',
  sourcePage: '',
  createdAt: 1,
  finishedAt: 0,
  ...overrides,
});

/** 构造路由参数 */
const createProps = (
  body: Record<string, unknown>,
): never =>
  ({
    requestBody: { body },
  }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetDownloader.mockReturnValue(downloader);
  mockedGetFfmpegPath.mockReturnValue({ available: true });
  downloader.list.mockReturnValue([]);
});

describe('createMediaDownload', () => {
  it('按扩展名识别 HLS 并创建任务', async () => {
    const task = createTask();
    downloader.start.mockResolvedValue(task);
    downloader.list.mockReturnValueOnce([]).mockReturnValue([task]);

    const result = await createMediaDownload(
      createProps({
        url: 'https://cdn.example.com/master.m3u8',
        dir: 'C:/downloads',
      }),
    );

    expect(downloader.start).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://cdn.example.com/master.m3u8',
        dir: 'C:/downloads',
        media: { kind: 'hls' },
      }),
    );
    expect(result.task).toBe(task);
    expect(result.duplicated).toBe(false);
    expect(result.tasks).toEqual([task]);
  });

  it('按扩展名识别 DASH 并支持显式类型', async () => {
    const task = createTask({ kind: 'dash' });
    downloader.start.mockResolvedValue(task);
    downloader.list.mockReturnValue([task]);

    await createMediaDownload(
      createProps({
        url: 'https://cdn.example.com/video.mpd?token=1',
        dir: 'C:/downloads',
      }),
    );
    await createMediaDownload(
      createProps({
        url: 'https://cdn.example.com/stream',
        dir: 'C:/downloads',
        kind: 'dash',
      }),
    );

    expect(downloader.start).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ media: { kind: 'dash' } }),
    );
    expect(downloader.start).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ media: { kind: 'dash' } }),
    );
  });

  it('拒绝非 http/https 链接', async () => {
    await expect(
      createMediaDownload(
        createProps({
          url: 'ftp://cdn.example.com/master.m3u8',
          dir: 'C:/downloads',
        }),
      ),
    ).rejects.toThrow('仅支持 http/https 媒体链接');
    expect(downloader.start).not.toHaveBeenCalled();
  });

  it('拒绝无法识别的媒体类型', async () => {
    await expect(
      createMediaDownload(
        createProps({
          url: 'https://cdn.example.com/video.mp4',
          dir: 'C:/downloads',
        }),
      ),
    ).rejects.toThrow('媒体类型无法识别');
    expect(downloader.start).not.toHaveBeenCalled();
  });

  it('透传下载器私网拒绝错误', async () => {
    downloader.start.mockRejectedValue(
      new BridgeError('private-url', '拒绝下载私网或本地地址', 403),
    );

    await expect(
      createMediaDownload(
        createProps({
          url: 'https://127.0.0.1/master.m3u8',
          dir: 'C:/downloads',
        }),
      ),
    ).rejects.toThrow('拒绝下载私网或本地地址');
  });

  it('FFmpeg 缺失时拒绝创建', async () => {
    mockedGetFfmpegPath.mockReturnValue({ available: false });

    await expect(
      createMediaDownload(
        createProps({
          url: 'https://cdn.example.com/master.m3u8',
          dir: 'C:/downloads',
        }),
      ),
    ).rejects.toThrow('FFmpeg 不可用');
    expect(downloader.start).not.toHaveBeenCalled();
  });

  it('命中同地址同目录的活动任务时直接复用', async () => {
    const existing = createTask({ status: 'downloading' });
    downloader.list.mockReturnValue([existing]);

    const result = await createMediaDownload(
      createProps({
        url: 'https://cdn.example.com/master.m3u8',
        dir: 'C:/downloads',
      }),
    );

    expect(downloader.start).not.toHaveBeenCalled();
    expect(result.task).toBe(existing);
    expect(result.duplicated).toBe(true);
  });

  it('拒绝缺失保存目录', async () => {
    await expect(
      createMediaDownload(
        createProps({
          url: 'https://cdn.example.com/master.m3u8',
          dir: '',
        }),
      ),
    ).rejects.toThrow('媒体保存目录不合法');
    expect(downloader.start).not.toHaveBeenCalled();
  });
});
