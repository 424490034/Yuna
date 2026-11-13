import { Aria2Application } from '../../../../../aria2/Aria2Application';
import getTaskMagnet from '../getTaskMagnet';

/** 历史缓存 URI 查询 */
const mockQueryTaskUris = jest.fn();

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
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

describe('getTaskMagnet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueryTaskUris.mockReturnValue([]);
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      infoHash: 'abcdef0123456789abcdef0123456789abcdef01',
      files: [{ path: '/downloads/demo.mkv' }],
      bittorrent: {
        announceList: [['udp://tracker.example:80/announce']],
        info: { name: '演示.mkv' },
      },
    });
  });

  it('优先返回历史缓存中的磁力链接', async () => {
    mockQueryTaskUris.mockReturnValue([
      'https://example.com/file.bin',
      'magnet:?xt=urn:btih:cached',
    ]);

    const result = await getTaskMagnet(request);

    expect(result.source).toBe('cache');
    expect(result.magnet).toBe('magnet:?xt=urn:btih:cached');
  });

  it('缺少缓存时基于 info hash 与 announceList 重建', async () => {
    const result = await getTaskMagnet(request);

    expect(result.source).toBe('rebuilt');
    expect(result.magnet).toBe(
      `magnet:?xt=urn:btih:abcdef0123456789abcdef0123456789abcdef01&dn=${encodeURIComponent(
        '演示.mkv',
      )}&tr=${encodeURIComponent('udp://tracker.example:80/announce')}`,
    );
    expect(result.trackers).toEqual(['udp://tracker.example:80/announce']);
  });

  it('缺少 info hash 时返回失败原因', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      files: [],
      bittorrent: { announceList: [] },
    });

    const result = await getTaskMagnet(request);

    expect(result.source).toBe('none');
    expect(result.magnet).toBeNull();
    expect(result.reason).toContain('缺少 info hash');
  });

  it('info hash 格式无效时返回失败原因', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'complete',
      infoHash: 'invalid',
      files: [],
      bittorrent: { announceList: [] },
    });

    const result = await getTaskMagnet(request);

    expect(result.source).toBe('none');
    expect(result.reason).toContain('格式无效');
  });

  it('引擎不可用时抛出错误', async () => {
    const original = Aria2Application.engineClient;
    (Aria2Application as { engineClient: unknown }).engineClient = undefined;
    await expect(getTaskMagnet(request)).rejects.toThrow(
      'Aria2 引擎客户端未初始化',
    );
    (Aria2Application as { engineClient: unknown }).engineClient = original;
  });
});
