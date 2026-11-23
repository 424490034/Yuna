import {
  buildRetryOverrides,
  filterRetryParamTasks,
  runRetryBatch,
  summarizeRetryOutcomes,
  toRetryParamValues,
} from '../retryParams';
import type { DownloadTaskView } from '../../types';
import type { TaskRequestPrefill } from '../../../../../../apis/aria2/query';

/** 构造任务视图 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.bin',
  type: 'http',
  status: 'error',
  tone: 'error',
  statusText: '已失败',
  totalBytes: 0,
  completedBytes: 0,
  downloadSpeed: 0,
  uploadSpeed: 0,
  connections: 0,
  etaSeconds: null,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: ['https://example.com/demo.bin'],
  isSeeding: false,
  ...overrides,
});

/** 构造预填数据 */
const createPrefill = (): TaskRequestPrefill => ({
  url: 'https://example.com/demo.bin',
  dir: 'C:/downloads',
  filename: 'demo.bin',
  split: 4,
  header: [
    'User-Agent: demo-agent',
    'Referer: https://example.com',
    'Cookie: sid=1',
    'Authorization: Bearer token',
    'X-Token: abc',
  ],
  proxy: 'http://127.0.0.1:7890',
  userAgent: null,
  referer: null,
});

describe('toRetryParamValues', () => {
  it('拆分核心头与自定义 Header', () => {
    const values = toRetryParamValues(createPrefill());

    expect(values).toEqual({
      url: 'https://example.com/demo.bin',
      dir: 'C:/downloads',
      filename: 'demo.bin',
      split: 4,
      userAgent: 'demo-agent',
      referer: 'https://example.com',
      allProxy: 'http://127.0.0.1:7890',
      cookie: 'sid=1',
      authorization: 'Bearer token',
      headers: 'X-Token: abc',
    });
  });
});

describe('buildRetryOverrides', () => {
  it('空字段提交空字符串以清除原选项', () => {
    const overrides = buildRetryOverrides(
      {
        url: 'https://cdn.example.com/new.bin',
        dir: '',
        filename: '',
        split: 8,
        userAgent: '',
        referer: '',
        allProxy: '',
        cookie: '',
        authorization: '',
        headers: '',
      },
      false,
    );

    expect(overrides).toEqual({
      uris: ['https://cdn.example.com/new.bin'],
      dir: '',
      out: '',
      split: 8,
      userAgent: '',
      referer: '',
      allProxy: '',
      cookie: '',
      authorization: '',
      headers: [],
    });
  });

  it('无有效分片数时不提交 split', () => {
    const overrides = buildRetryOverrides({ url: '', split: 0 }, false);

    expect(overrides.split).toBeUndefined();
  });

  it('BT 任务不提交 URI 覆盖', () => {
    const overrides = buildRetryOverrides(
      { url: 'https://cdn.example.com/new.bin', dir: 'C:/bt' },
      true,
    );

    expect(overrides.uris).toBeUndefined();
    expect(overrides.dir).toBe('C:/bt');
  });
});

describe('filterRetryParamTasks', () => {
  it('仅保留失败或已移除的 HTTP/FTP 任务', () => {
    const tasks = [
      createTask({ id: 'http-error', status: 'error', type: 'http' }),
      createTask({ id: 'ftp-removed', status: 'removed', type: 'ftp' }),
      createTask({ id: 'http-complete', status: 'complete', type: 'http' }),
      createTask({ id: 'bt-error', status: 'error', type: 'bt' }),
    ];

    expect(filterRetryParamTasks(tasks).map((task) => task.id)).toEqual([
      'http-error',
      'ftp-removed',
    ]);
  });
});

describe('runRetryBatch', () => {
  it('从起始位置逐条执行并记录失败', async () => {
    const retry = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('boom'));

    const outcomes = await runRetryBatch({
      tasks: [
        createTask({ id: 'gid-0' }),
        createTask({ id: 'gid-1' }),
        createTask({ id: 'gid-2' }),
      ],
      startIndex: 1,
      overrides: { dir: '/downloads' },
      retry,
    });

    expect(outcomes).toEqual(['success', 'failed']);
    expect(retry).toHaveBeenNthCalledWith(1, 'gid-1', { dir: '/downloads' });
    expect(retry).toHaveBeenNthCalledWith(2, 'gid-2', { dir: '/downloads' });
  });
});

describe('summarizeRetryOutcomes', () => {
  it('统计成功、失败与跳过', () => {
    expect(
      summarizeRetryOutcomes(['success', 'failed', 'skipped', 'failed']),
    ).toEqual({ succeeded: 1, failed: 2, skipped: 1 });
  });
});
