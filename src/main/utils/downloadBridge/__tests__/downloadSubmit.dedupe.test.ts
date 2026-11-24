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

jest.mock('../mediaDownload', () => ({
  getSharedMediaDownloader: () => ({ start: jest.fn() }),
}));

/** 引擎添加入口替身 */
const mockAddUri = (
  Aria2Application as unknown as { engineClient: { addUri: jest.Mock } }
).engineClient.addUri;
/** 历史库替身 */
const mockStore = getAria2HistoryStore() as unknown as {
  upsertTaskUris: jest.Mock;
  findTaskGidsByUri: jest.Mock;
};

/** 公网解析结果 */
const resolvePublic = async (): Promise<string[]> => ['93.184.216.34'];

describe('桥接提交地址去重', () => {
  beforeEach(() => {
    mockAddUri.mockReset();
    mockStore.upsertTaskUris.mockReset();
    mockStore.findTaskGidsByUri.mockReset();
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
});
