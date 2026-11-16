import { act, renderHook } from '@testing-library/react';
import { t } from '../../../i18n';
import { useMediaSubmit } from '../hooks/useMediaSubmit';
import type { LinkSubmissionResult } from '../submission';

/** 创建媒体任务接口 */
const mockCreateMedia = jest.fn();

jest.mock('../../../../../apis/aria2/media', () => ({
  useCreateMediaDownload: () => [null, mockCreateMedia],
}));

/** 创建成功响应 */
const createResponse = () => ({
  data: {
    task: { id: 'media-1' },
    tasks: [],
    duplicated: false,
  },
});

describe('useMediaSubmit', () => {
  beforeEach(() => {
    mockCreateMedia.mockReset();
  });

  it('按媒体类型创建任务并透传请求参数', async () => {
    mockCreateMedia.mockResolvedValue(createResponse());
    const { result } = renderHook(() => useMediaSubmit());

    let results: LinkSubmissionResult[] = [];
    await act(async () => {
      results = await result.current.submitMedia(
        [
          { line: 0, url: 'https://cdn.example.com/master.m3u8' },
          { line: 1, url: 'https://cdn.example.com/video.mpd' },
        ],
        {
          dir: ' C:/downloads ',
          filename: 'video.mp4',
          referer: 'https://example.com/watch',
          userAgent: 'UA/1.0',
          cookie: 'session=1',
          headers: ['X-Token: abc'],
        },
      );
    });

    expect(mockCreateMedia).toHaveBeenNthCalledWith(1, {
      data: {
        url: 'https://cdn.example.com/master.m3u8',
        dir: 'C:/downloads',
        kind: 'hls',
        filename: 'video.mp4',
        referrer: 'https://example.com/watch',
        userAgent: 'UA/1.0',
        headers: { 'X-Token': 'abc', cookie: 'session=1' },
      },
    });
    expect(mockCreateMedia).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ data: expect.objectContaining({ kind: 'dash' }) }),
    );
    expect(results).toEqual([
      {
        line: 0,
        url: 'https://cdn.example.com/master.m3u8',
        ok: true,
        error: '',
      },
      {
        line: 1,
        url: 'https://cdn.example.com/video.mpd',
        ok: true,
        error: '',
      },
    ]);
  });

  it('请求期间展示 loading 并释放', async () => {
    let resolveCreate: ((value: unknown) => void) | undefined;
    mockCreateMedia.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const { result } = renderHook(() => useMediaSubmit());
    let pending: Promise<LinkSubmissionResult[]> | undefined;

    act(() => {
      pending = result.current.submitMedia(
        [{ line: 0, url: 'https://cdn.example.com/master.m3u8' }],
        { dir: 'C:/downloads' },
      );
    });
    expect(result.current.submitting).toBe(true);

    await act(async () => {
      resolveCreate?.(createResponse());
      await pending;
    });
    expect(result.current.submitting).toBe(false);
    expect(mockCreateMedia).toHaveBeenCalledTimes(1);
  });

  it('提交中再次调用不会重复创建', async () => {
    mockCreateMedia.mockImplementation(() => new Promise(() => undefined));
    const { result } = renderHook(() => useMediaSubmit());

    let first: Promise<LinkSubmissionResult[]> | undefined;
    act(() => {
      first = result.current.submitMedia(
        [{ line: 0, url: 'https://cdn.example.com/master.m3u8' }],
        { dir: 'C:/downloads' },
      );
    });

    let second: LinkSubmissionResult[] = [];
    await act(async () => {
      second = await result.current.submitMedia(
        [{ line: 1, url: 'https://cdn.example.com/video.mpd' }],
        { dir: 'C:/downloads' },
      );
    });

    expect(first).toBeDefined();
    expect(second).toEqual([]);
    expect(mockCreateMedia).toHaveBeenCalledTimes(1);
  });

  it('保留服务端错误信息并标记失败', async () => {
    mockCreateMedia.mockRejectedValue({
      response: { data: { message: 'FFmpeg 不可用，请先安装' } },
    });
    const { result } = renderHook(() => useMediaSubmit());

    let results: LinkSubmissionResult[] = [];
    await act(async () => {
      results = await result.current.submitMedia(
        [{ line: 0, url: 'https://cdn.example.com/master.m3u8' }],
        { dir: 'C:/downloads' },
      );
    });

    expect(results).toEqual([
      {
        line: 0,
        url: 'https://cdn.example.com/master.m3u8',
        ok: false,
        error: 'FFmpeg 不可用，请先安装',
      },
    ]);
  });

  it('缺少保存目录时不发起请求', async () => {
    const { result } = renderHook(() => useMediaSubmit());

    let results: LinkSubmissionResult[] = [];
    await act(async () => {
      results = await result.current.submitMedia(
        [{ line: 0, url: 'https://cdn.example.com/master.m3u8' }],
        { dir: '   ' },
      );
    });

    expect(mockCreateMedia).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({
      ok: false,
      error: t('Select a save directory for media downloads'),
    });
  });

  it('非媒体链接返回不支持', async () => {
    const { result } = renderHook(() => useMediaSubmit());

    let results: LinkSubmissionResult[] = [];
    await act(async () => {
      results = await result.current.submitMedia(
        [{ line: 0, url: 'https://cdn.example.com/video.mp4' }],
        { dir: 'C:/downloads' },
      );
    });

    expect(mockCreateMedia).not.toHaveBeenCalled();
    expect(results[0]).toMatchObject({
      ok: false,
      error: t('Unsupported media link'),
    });
  });
});
