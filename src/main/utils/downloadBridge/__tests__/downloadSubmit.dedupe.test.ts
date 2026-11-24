import { createAria2Submitter } from '../downloadSubmit';
import { Aria2Application } from '../../aria2/Aria2Application';
import { getAria2HistoryStore } from '../../aria2/storage/Aria2HistoryStore';

jest.mock('../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: { getSystemConfig: () => '/downloads' },
    engineClient: { addUri: jest.fn() },
  },
}));

jest.mock('../../aria2/storage/Aria2HistoryStore', () => {
  const store = {
    upsertTaskUris: jest.fn(),
    findTaskGidsByUri: jest.fn(),
  };
  return { getAria2HistoryStore: () => store };
});

jest.mock('../mediaDownload', () => {
  const downloader = { start: jest.fn(), list: jest.fn() };
  return { getSharedMediaDownloader: () => downloader };
});

/** 引擎添加入口替身 */
const mockAddUri = (
  Aria2Application as unknown as { engineClient: { addUri: jest.Mock } }
).engineClient.addUri;
/** 历史库替身 */
const mockStore = getAria2HistoryStore() as unknown as {
  upsertTaskUris: jest.Mock;
  findTaskGidsByUri: jest.Mock;
};

/** 媒体下载器替身 */
const mockMediaDownloader = (
  jest.requireMock('../mediaDownload') as {
    getSharedMediaDownloader: () => {
      start: jest.Mock;
      list: jest.Mock;
    };
  }
).getSharedMediaDownloader();

/** 公网解析结果 */
const resolvePublic = async (): Promise<string[]> => ['93.184.216.34'];

describe('桥接提交地址去重', () => {
  beforeEach(() => {
    mockAddUri.mockReset();
    mockStore.upsertTaskUris.mockReset();
    mockStore.findTaskGidsByUri.mockReset();
    mockMediaDownloader.start.mockReset();
    mockMediaDownloader.list.mockReset();
    mockMediaDownloader.list.mockReturnValue([]);
  });

  // 已存在同一地址任务时复用且不再创建
  it('地址已存在时返回既有任务且不重复下载', async () => {
    mockStore.findTaskGidsByUri.mockReturnValue(['gid-existing']);
    const submitter = createAria2Submitter({
      getDefaultDir: () => '/downloads',
      resolveHost: resolvePublic,
    });

    const result = await submitter.submit({
      url: 'https://downloads.example.com/a.bin',
    });

    expect(result).toEqual({ taskId: 'gid-existing', duplicate: true });
    expect(mockAddUri).not.toHaveBeenCalled();
  });

  // 无匹配时正常创建
  it('地址不存在时正常创建任务', async () => {
    mockStore.findTaskGidsByUri.mockReturnValue([]);
    mockAddUri.mockResolvedValue(['gid-new']);
    const submitter = createAria2Submitter({
      getDefaultDir: () => '/downloads',
      resolveHost: resolvePublic,
    });

    const result = await submitter.submit({
      url: 'https://downloads.example.com/a.bin',
    });

    expect(mockAddUri).toHaveBeenCalledTimes(1);
    expect(mockStore.upsertTaskUris).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ taskId: 'gid-new', duplicate: false });
  });

  // 媒体清单地址已存在时复用，重启后用持久任务表兜底
  it('媒体地址已存在时返回既有任务且不重复下载', async () => {
    mockMediaDownloader.list.mockReturnValue([
      {
        id: 'media-existing',
        url: 'https://cdn.example.com/index.m3u8',
        status: 'downloading',
      },
    ]);
    const submitter = createAria2Submitter({
      getDefaultDir: () => '/downloads',
      resolveHost: resolvePublic,
    });

    const result = await submitter.submit({
      url: 'https://cdn.example.com/index.m3u8',
      media: { kind: 'hls' },
    });

    expect(result).toEqual({ taskId: 'media-existing', duplicate: true });
    expect(mockMediaDownloader.start).not.toHaveBeenCalled();
  });

  // 媒体任务已被取消时不再复用
  it('已取消的媒体任务不参与去重', async () => {
    mockMediaDownloader.list.mockReturnValue([
      {
        id: 'media-cancelled',
        url: 'https://cdn.example.com/index.m3u8',
        status: 'cancelled',
      },
    ]);
    mockMediaDownloader.start.mockResolvedValue({ id: 'media-new' });
    const submitter = createAria2Submitter({
      getDefaultDir: () => '/downloads',
      resolveHost: resolvePublic,
    });

    const result = await submitter.submit({
      url: 'https://cdn.example.com/index.m3u8',
      media: { kind: 'hls' },
    });

    expect(mockMediaDownloader.start).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ taskId: 'media-new', duplicate: false });
  });
});
