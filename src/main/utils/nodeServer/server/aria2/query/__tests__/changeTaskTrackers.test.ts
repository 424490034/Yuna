import { Aria2Application } from '../../../../../aria2/Aria2Application';
import { getAria2TorrentStore } from '../../../../../aria2/storage/Aria2TorrentStore';
import { parseTorrentDetail } from '../../../../../aria2/utils/btTorrent';
import changeTaskTrackers from '../changeTaskTrackers';

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: {
      fetchTaskItem: jest.fn(),
      getOption: jest.fn(),
      getGlobalOption: jest.fn(),
      changeOption: jest.fn(),
    },
    trackerService: {
      getList: jest.fn(),
    },
  },
}));

jest.mock('../../../../../aria2/storage/Aria2TorrentStore', () => ({
  getAria2TorrentStore: jest.fn(),
}));

jest.mock('../../../../../aria2/utils/btTorrent', () => ({
  parseTorrentDetail: jest.fn(),
}));

/** 获取引擎客户端 mock */
const getClient = () =>
  Aria2Application.engineClient as NonNullable<
    typeof Aria2Application.engineClient
  >;

/** 构造请求 */
const request = (body: Record<string, unknown>) =>
  ({
    requestBody: { body },
    source: 'request',
    responseBody: {},
  }) as never;

describe('changeTaskTrackers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getAria2TorrentStore as jest.Mock).mockReturnValue({
      find: jest.fn(() => Buffer.from('torrent')),
    });
    (parseTorrentDetail as jest.Mock).mockReturnValue({ private: false });
    (Aria2Application.trackerService?.getList as jest.Mock).mockResolvedValue({
      effective: ['udp://global.example:80/announce'],
      blacklist: ['udp://blocked.example:80/announce'],
      healthMap: {
        'udp://global.example:80/announce': {
          url: 'udp://global.example:80/announce',
          protocol: 'udp',
          status: 'healthy',
          lastProbeMs: 20,
          lastProbeAt: 1,
          successCount: 1,
          failCount: 0,
          successRate: 1,
        },
      },
    });
    (getClient().fetchTaskItem as jest.Mock).mockResolvedValue({
      status: 'active',
      dir: 'C:/downloads',
      infoHash: 'hash-1',
      bittorrent: {
        announceList: [['udp://native.example:80/announce']],
      },
    });
    (getClient().getOption as jest.Mock).mockResolvedValue({
      btTracker:
        'udp://native.example:80/announce,udp://blocked.example:80/announce',
    });
  });

  it('预览模式返回合并计划', async () => {
    const result = await changeTaskTrackers(
      request({ gid: 'gid-1', trackers: [], mode: 'preview' }),
    );

    expect(result.plan?.original).toEqual([
      'udp://native.example:80/announce',
    ]);
    expect(result.plan?.added).toEqual([
      'udp://global.example:80/announce',
    ]);
    expect(result.plan?.excluded).toEqual([
      'udp://blocked.example:80/announce',
    ]);
    expect(result.plan?.requiresPause).toBe(true);
    expect(result.trackers).toEqual([
      'udp://native.example:80/announce',
      'udp://global.example:80/announce',
    ]);
    expect(result.healthMap?.['udp://global.example:80/announce'].status).toBe(
      'healthy',
    );
    expect(getClient().changeOption).not.toHaveBeenCalled();
  });

  it('预览模式识别私有种子', async () => {
    (parseTorrentDetail as jest.Mock).mockReturnValue({ private: true });

    const result = await changeTaskTrackers(
      request({ gid: 'gid-1', trackers: [], mode: 'preview' }),
    );

    expect(result.plan?.isPrivate).toBe(true);
    expect(result.plan?.added).toEqual([]);
  });

  it('预览模式将 GID not found 转为可读错误', async () => {
    (getClient().fetchTaskItem as jest.Mock).mockRejectedValue(
      new Error('GID gid-1 not found'),
    );

    await expect(
      changeTaskTrackers(
        request({ gid: 'gid-1', trackers: [], mode: 'preview' }),
      ),
    ).rejects.toThrow('任务已不在下载引擎中，无法读取 Tracker 信息');
  });

  it('写入模式去重后写入 bt-tracker', async () => {
    (getClient().changeOption as jest.Mock).mockResolvedValue('OK');

    const result = await changeTaskTrackers(
      request({
        gid: 'gid-1',
        trackers: [
          ' udp://a.example:80/announce ',
          'udp://a.example:80/announce',
          'udp://b.example:80/announce',
        ],
        mode: 'write',
      }),
    );

    expect(result.trackers).toEqual([
      'udp://a.example:80/announce',
      'udp://b.example:80/announce',
    ]);
    expect(getClient().changeOption).toHaveBeenCalledWith({
      gid: 'gid-1',
      options: {
        'bt-tracker':
          'udp://a.example:80/announce,udp://b.example:80/announce',
      },
    });
  });

  it('写入模式只写入编辑后的列表', async () => {
    (getClient().changeOption as jest.Mock).mockResolvedValue('OK');

    const result = await changeTaskTrackers(
      request({
        gid: 'gid-1',
        trackers: ['udp://b.example:80/announce'],
        mode: 'write',
      }),
    );

    expect(result.trackers).toEqual(['udp://b.example:80/announce']);
    expect(getClient().changeOption).toHaveBeenCalledWith({
      gid: 'gid-1',
      options: { 'bt-tracker': 'udp://b.example:80/announce' },
    });
  });

  it('写入空列表时清空任务 Tracker', async () => {
    (getClient().changeOption as jest.Mock).mockResolvedValue('OK');

    const result = await changeTaskTrackers(
      request({ gid: 'gid-1', trackers: [], mode: 'write' }),
    );

    expect(result.trackers).toEqual([]);
    expect(getClient().changeOption).toHaveBeenCalledWith({
      gid: 'gid-1',
      options: { 'bt-tracker': '' },
    });
  });
});
