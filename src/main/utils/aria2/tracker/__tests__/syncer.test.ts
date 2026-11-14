import axios from 'axios';
import {
  TRACKER_MAX_SOURCE_BYTES,
  TRACKER_MAX_SOURCE_URLS,
} from '../constants';
import { fetchSourceResults, parseTrackerSource } from '../syncer';
import type { TrackerSource, TrackerSourceSnapshot } from '../types';

jest.mock('axios');

/** axios mock */
const mockedAxios = axios as jest.Mocked<typeof axios>;

/** 代理配置 */
const proxy = { enable: false, server: '', scope: [] };

/** 构造来源 */
const makeSource = (id: string, url: string): TrackerSource => ({
  id,
  label: id,
  url,
  builtin: false,
  enabled: true,
  cdn: false,
});

/** 构造快照 */
const makeSnapshot = (
  id: string,
  url: string,
  urls: string[],
): TrackerSourceSnapshot => ({
  id,
  url,
  kind: 'tracker',
  urls,
  lastAttemptAt: Date.now(),
  lastSuccessAt: Date.now(),
  contentChangedAt: Date.now(),
  etag: '"etag-1"',
  lastModified: 'Mon, 01 Jan 2024 00:00:00 GMT',
  error: null,
  failures: 0,
  nextRetryAt: null,
});

describe('parseTrackerSource', () => {
  it('去重并过滤注释', () => {
    expect(
      parseTrackerSource('# comment\nhttp://a.example/announce\nhttp://a.example/announce\n'),
    ).toEqual(['http://a.example/announce']);
  });

  it('拦截 HTML 等非法内容', () => {
    expect(() => parseTrackerSource('<html>bad</html>')).toThrow('invalid');
  });
});

describe('fetchSourceResults', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('携带条件请求头并在 304 时复用缓存', async () => {
    const source = makeSource('src', 'https://a.example/list.txt');
    mockedAxios.get.mockResolvedValue({
      status: 304,
      headers: {},
      data: '',
    } as never);

    const result = await fetchSourceResults([source], proxy, {
      src: makeSnapshot('src', source.url, ['http://h1.example/announce']),
    });

    expect(mockedAxios.get).toHaveBeenCalledWith(
      source.url,
      expect.objectContaining({
        headers: expect.objectContaining({
          'If-None-Match': '"etag-1"',
          'If-Modified-Since': 'Mon, 01 Jan 2024 00:00:00 GMT',
        }),
      }),
    );
    expect(result.sourceStatus.src).toMatchObject({
      ok: true,
      notModified: true,
      urls: ['http://h1.example/announce'],
    });
  });

  it('无缓存时的 304 视为缺失缓存', async () => {
    const source = makeSource('src', 'https://a.example/list.txt');
    mockedAxios.get.mockResolvedValue({
      status: 304,
      headers: {},
      data: '',
    } as never);

    const result = await fetchSourceResults([source], proxy);
    expect(result.sourceStatus.src).toMatchObject({
      ok: false,
      failure: 'missing-cache',
    });
  });

  it('超过响应体大小上限时失败', async () => {
    const source = makeSource('src', 'https://a.example/list.txt');
    mockedAxios.get.mockResolvedValue({
      status: 200,
      headers: { 'content-length': String(TRACKER_MAX_SOURCE_BYTES + 1) },
      data: '',
    } as never);

    const result = await fetchSourceResults([source], proxy);
    expect(result.sourceStatus.src).toMatchObject({ ok: false, failure: 'limit' });
  });

  it('URL 数量超过上限时失败', async () => {
    const source = makeSource('src', 'https://a.example/list.txt');
    const text = Array.from(
      { length: TRACKER_MAX_SOURCE_URLS + 1 },
      (_, index) => `udp://h${index}.example:80/announce`,
    ).join('\n');
    mockedAxios.get.mockResolvedValue({
      status: 200,
      headers: {},
      data: text,
    } as never);

    const result = await fetchSourceResults([source], proxy);
    expect(result.sourceStatus.src).toMatchObject({ ok: false, failure: 'limit' });
  });

  it('网络失败在同批次重试一次', async () => {
    const source = makeSource('src', 'https://a.example/list.txt');
    mockedAxios.get
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: 'http://h.example/announce',
      } as never);

    const result = await fetchSourceResults([source], proxy);
    expect(mockedAxios.get).toHaveBeenCalledTimes(2);
    expect(result.sourceStatus.src.ok).toBe(true);
  });
});
