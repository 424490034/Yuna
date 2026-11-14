import { act, renderHook, waitFor } from '@testing-library/react';
import {
  useCancelMediaDownload,
  useListMediaDownloads,
} from '../../../../../../apis/aria2/media';
import type { MediaDownloadTask } from '../../../../../../apis/aria2/media';
import { useMediaTasks } from '../useMediaTasks';

jest.mock('../../../../../../apis/aria2/media', () => ({
  useListMediaDownloads: jest.fn(),
  useCancelMediaDownload: jest.fn(),
}));

/** 列表请求 mock */
const fetchList = jest.fn();
/** 取消请求 mock */
const cancelRequest = jest.fn();
/** 列表 hook mock */
const mockedList = useListMediaDownloads as jest.Mock;
/** 取消 hook mock */
const mockedCancel = useCancelMediaDownload as jest.Mock;

/** 创建媒体任务 */
const createTask = (
  overrides: Partial<MediaDownloadTask> = {},
): MediaDownloadTask => ({
  id: 'media-1',
  url: 'https://cdn.example.com/master.m3u8',
  kind: 'hls',
  outputPath: 'C:/downloads/video.mp4',
  filename: 'video.mp4',
  status: 'downloading',
  downloadedBytes: 1024,
  speed: '1.0x',
  progress: '',
  progressPercent: 50,
  durationMs: 2000,
  processedMs: 1000,
  error: '',
  sourcePage: '',
  createdAt: 1,
  finishedAt: 0,
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockedList.mockReturnValue([{}, fetchList, jest.fn()]);
  mockedCancel.mockReturnValue([{}, cancelRequest, jest.fn()]);
  fetchList.mockResolvedValue({ data: { tasks: [createTask()] } });
  cancelRequest.mockResolvedValue({
    data: { ok: true, tasks: [createTask({ status: 'cancelled' })] },
  });
});

describe('useMediaTasks', () => {
  it('首次挂载拉取媒体任务', async () => {
    const { result } = renderHook(() => useMediaTasks());
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));
    expect(result.current.tasks[0].filename).toBe('video.mp4');
    expect(result.current.error).toBe('');
  });

  it('取消任务后更新列表并清理 loading', async () => {
    const { result } = renderHook(() => useMediaTasks());
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));

    let ok = false;
    await act(async () => {
      ok = await result.current.cancelTask('media-1');
    });
    expect(ok).toBe(true);
    expect(cancelRequest).toHaveBeenCalledWith({ data: { id: 'media-1' } });
    expect(result.current.tasks[0].status).toBe('cancelled');
    expect(result.current.pendingIds).toHaveLength(0);
  });

  it('拉取失败时暴露错误信息', async () => {
    fetchList.mockRejectedValue(new Error('network down'));
    const { result } = renderHook(() => useMediaTasks());
    await waitFor(() => expect(result.current.error).toBe('network down'));
  });
});
