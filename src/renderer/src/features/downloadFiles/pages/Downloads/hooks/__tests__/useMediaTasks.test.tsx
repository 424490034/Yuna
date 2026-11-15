import { act, renderHook, waitFor } from '@testing-library/react';
import {
  useCancelMediaDownload,
  useClearMediaDownloads,
  useListMediaDownloads,
  usePauseMediaDownload,
  useResumeMediaDownload,
  useRetryMediaDownload,
} from '../../../../../../apis/aria2/media';
import type { MediaDownloadTask } from '../../../../../../apis/aria2/media';
import { useMediaTasks } from '../useMediaTasks';

jest.mock('../../../../../../apis/aria2/media', () => ({
  useListMediaDownloads: jest.fn(),
  useCancelMediaDownload: jest.fn(),
  usePauseMediaDownload: jest.fn(),
  useResumeMediaDownload: jest.fn(),
  useRetryMediaDownload: jest.fn(),
  useClearMediaDownloads: jest.fn(),
}));

/** 列表请求 mock */
const fetchList = jest.fn();
/** 取消请求 mock */
const cancelRequest = jest.fn();
/** Pause request mock */
const pauseRequest = jest.fn();
/** Resume request mock */
const resumeRequest = jest.fn();
/** Retry request mock */
const retryRequest = jest.fn();
/** Clear request mock */
const clearRequest = jest.fn();
/** 列表 hook mock */
const mockedList = useListMediaDownloads as jest.Mock;
/** 取消 hook mock */
const mockedCancel = useCancelMediaDownload as jest.Mock;
/** Pause hook mock */
const mockedPause = usePauseMediaDownload as jest.Mock;
/** Resume hook mock */
const mockedResume = useResumeMediaDownload as jest.Mock;
/** Retry hook mock */
const mockedRetry = useRetryMediaDownload as jest.Mock;
/** Clear hook mock */
const mockedClear = useClearMediaDownloads as jest.Mock;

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
  mockedPause.mockReturnValue([{}, pauseRequest, jest.fn()]);
  mockedResume.mockReturnValue([{}, resumeRequest, jest.fn()]);
  mockedRetry.mockReturnValue([{}, retryRequest, jest.fn()]);
  mockedClear.mockReturnValue([{}, clearRequest, jest.fn()]);
  fetchList.mockResolvedValue({ data: { tasks: [createTask()] } });
  cancelRequest.mockResolvedValue({
    data: { ok: true, tasks: [createTask({ status: 'cancelled' })] },
  });
  retryRequest.mockResolvedValue({
    data: { ok: true, tasks: [createTask({ status: 'downloading' })] },
  });
  pauseRequest.mockResolvedValue({
    data: { ok: true, tasks: [createTask({ status: 'paused' })] },
  });
  resumeRequest.mockResolvedValue({
    data: { ok: true, tasks: [createTask({ status: 'downloading' })] },
  });
  clearRequest.mockResolvedValue({ data: { tasks: [] } });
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

  it('暂停与恢复任务并更新列表状态', async () => {
    const { result } = renderHook(() => useMediaTasks());
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));

    let paused = false;
    await act(async () => {
      paused = await result.current.pauseTask('media-1');
    });
    expect(paused).toBe(true);
    expect(pauseRequest).toHaveBeenCalledWith({ data: { id: 'media-1' } });
    expect(result.current.tasks[0].status).toBe('paused');
    expect(result.current.pendingIds).toHaveLength(0);

    let resumed = false;
    await act(async () => {
      resumed = await result.current.resumeTask('media-1');
    });
    expect(resumed).toBe(true);
    expect(resumeRequest).toHaveBeenCalledWith({ data: { id: 'media-1' } });
    expect(result.current.tasks[0].status).toBe('downloading');
    expect(result.current.pendingIds).toHaveLength(0);
  });

  it('拉取失败时暴露错误信息', async () => {
    fetchList.mockRejectedValue(new Error('network down'));
    const { result } = renderHook(() => useMediaTasks());
    await waitFor(() => expect(result.current.error).toBe('network down'));
  });

  it('retries a media task and clears finished tasks', async () => {
    const { result } = renderHook(() => useMediaTasks());
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));

    let retried = false;
    await act(async () => {
      retried = await result.current.retryTask('media-1');
    });
    expect(retried).toBe(true);
    expect(retryRequest).toHaveBeenCalledWith({ data: { id: 'media-1' } });
    expect(result.current.tasks[0].status).toBe('downloading');

    let cleared = false;
    await act(async () => {
      cleared = await result.current.clearFinished();
    });
    expect(cleared).toBe(true);
    expect(clearRequest).toHaveBeenCalledWith({ data: null });
    expect(result.current.tasks).toEqual([]);
    expect(result.current.clearing).toBe(false);
  });
});
