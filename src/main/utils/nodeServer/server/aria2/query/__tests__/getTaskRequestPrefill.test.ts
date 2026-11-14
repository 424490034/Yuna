import { Aria2Application } from '../../../../../aria2/Aria2Application';
import getTaskRequestPrefill from '../getTaskRequestPrefill';

/** 历史缓存 URI 查询 */
const mockQueryTaskUris = jest.fn();

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      getOption: jest.fn(),
      getTaskUris: jest.fn(),
    },
  },
}));

jest.mock('../../../../../aria2/storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => ({
    queryTaskUris: mockQueryTaskUris,
  }),
}));

/** 测试请求 */
const request = {
  requestBody: { body: { gid: 'gid-1' } },
  source: 'request',
  responseBody: {},
} as never;

/** 读取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

describe('getTaskRequestPrefill', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueryTaskUris.mockReturnValue([]);
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'error',
      dir: '/downloads',
      files: [{ path: '/downloads/demo.bin' }],
    });
    (getClient().getOption as jest.Mock).mockResolvedValue({
      dir: '/downloads',
      out: 'demo.bin',
      split: '8',
      header: ['User-Agent: demo-agent', 'Referer: https://example.com'],
      allProxy: 'http://127.0.0.1:7890',
    });
    (getClient().getTaskUris as jest.Mock).mockResolvedValue([
      [{ uri: 'https://example.com/demo.bin' }],
    ]);
  });

  it('汇总 URL、目录、文件名、分片、请求头与代理', async () => {
    const result = await getTaskRequestPrefill(request);

    expect(result).toEqual({
      url: 'https://example.com/demo.bin',
      dir: '/downloads',
      filename: 'demo.bin',
      split: 8,
      header: ['User-Agent: demo-agent', 'Referer: https://example.com'],
      proxy: 'http://127.0.0.1:7890',
      userAgent: 'demo-agent',
      referer: 'https://example.com',
    });
  });

  it('引擎 URI 已清理时回退到历史缓存', async () => {
    (getClient().getTaskUris as jest.Mock).mockResolvedValue([]);
    mockQueryTaskUris.mockReturnValue(['https://cached.example.com/file.bin']);

    const result = await getTaskRequestPrefill(request);

    expect(result.url).toBe('https://cached.example.com/file.bin');
  });

  it('缺少分片与代理时返回空值', async () => {
    (getClient().getOption as jest.Mock).mockResolvedValue({});

    const result = await getTaskRequestPrefill(request);

    expect(result.split).toBeNull();
    expect(result.proxy).toBeNull();
    expect(result.filename).toBe('demo.bin');
  });

  it('任务不存在时抛出错误', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue(undefined);

    await expect(getTaskRequestPrefill(request)).rejects.toThrow('未找到任务');
  });
});
