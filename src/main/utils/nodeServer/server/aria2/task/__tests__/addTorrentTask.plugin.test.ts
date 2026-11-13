import addTorrentTask from '../addTorrentTask';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import {
  getMagnetMetadataManager,
} from '../../../../../aria2/task/magnetMetadataRuntime';
import { applyBeforeCreatePluginHooks } from '../../../../../downloadPlugins';

jest.mock('../../../../../downloadPlugins', () => ({
  applyBeforeCreatePluginHooks: jest.fn(),
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    engineClient: { addUri: jest.fn() },
    configManager: {
      getSystemConfig: jest.fn(() => 'C:/default'),
      getUserConfig: jest.fn(() => []),
      setUserConfig: jest.fn(),
    },
  },
}));

jest.mock('../../../../../aria2/task/magnetMetadataRuntime', () => ({
  getMagnetMetadataManager: jest.fn(),
}));

jest.mock('../../../../../aria2/task/magnetMetadataOptions', () => ({
  readMagnetMetadataSettings: jest.fn(() => ({})),
}));

jest.mock('../../../../../aria2/task/magnetMetadataProvider', () => ({
  setMagnetMetadataProviders: jest.fn(),
}));

jest.mock('../../../../../aria2/task/torrentTaskAdd', () => ({
  addParsedBtTask: jest.fn(),
  resolveTorrentSelectedFiles: jest.fn(() => []),
}));

jest.mock('../../../../../aria2/utils/torrent', () => ({
  parseTorrentMetadata: jest.fn(),
}));

jest.mock('../../../../../aria2/storage/Aria2TorrentStore', () => ({
  getAria2TorrentStore: () => ({ saveBase64: jest.fn() }),
}));

jest.mock('../../../../../aria2/storage/Aria2HistoryStore', () => ({
  getAria2HistoryStore: () => ({ upsertTaskUris: jest.fn() }),
}));

jest.mock('../../../../../aria2/utils/directoryHistory', () => ({
  updateDirectoryHistory: jest.fn(() => []),
}));

jest.mock('../../../../../logger', () => ({
  aria2Logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

/** 引擎客户端 mock */
const engineClient = Aria2Application.engineClient as unknown as {
  addUri: jest.Mock;
};

/** 插件钩子 mock */
const applyHooks = applyBeforeCreatePluginHooks as jest.MockedFunction<
  typeof applyBeforeCreatePluginHooks
>;

describe('addTorrentTask plugin integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    engineClient.addUri.mockResolvedValue(['g2']);
    (getMagnetMetadataManager as jest.Mock).mockReturnValue({
      submit: jest.fn().mockResolvedValue({ kind: 'passthrough' }),
      finalize: jest.fn(),
    });
  });

  it('磁力链接经过插件改写后提交引擎', async () => {
    applyHooks.mockResolvedValue({
      request: {
        taskType: 'torrent',
        uris: ['magnet:?xt=urn:btih:def', 'https://mirror.example.com/webseed'],
        saveDir: 'D:/mirror',
        options: { dir: 'D:/mirror' },
      },
      appliedPlugins: ['builtin.url-resolver'],
      errors: [],
    });

    const result = await addTorrentTask({
      requestBody: {
        body: {
          torrent: 'magnet:?xt=urn:btih:abc',
          options: { dir: 'D:/origin' },
        },
      },
    } as unknown as Parameters<typeof addTorrentTask>[0]);

    expect(applyHooks).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: 'torrent',
        uris: ['magnet:?xt=urn:btih:abc'],
        saveDir: 'D:/origin',
      }),
    );
    expect(engineClient.addUri).toHaveBeenCalledWith({
      uris: ['magnet:?xt=urn:btih:def', 'https://mirror.example.com/webseed'],
      options: { dir: 'D:/mirror' },
    });
    expect(result).toEqual(['g2']);
  });

  it('种子文件的外部链接经过插件改写后进入 BT 添加流程', async () => {
    const { parseTorrentMetadata } = jest.requireMock<
      typeof import('../../../../../aria2/utils/torrent')
    >('../../../../../aria2/utils/torrent');
    const { addParsedBtTask } = jest.requireMock<
      typeof import('../../../../../aria2/task/torrentTaskAdd')
    >('../../../../../aria2/task/torrentTaskAdd');
    (parseTorrentMetadata as jest.Mock).mockReturnValue({
      infoHash: 'hash',
      name: 'file.bin',
      multiFile: false,
      files: [],
    });
    (addParsedBtTask as jest.Mock).mockResolvedValue('g3');
    applyHooks.mockResolvedValue({
      request: {
        taskType: 'torrent',
        uris: ['https://mirror.example.com/webseed'],
        saveDir: 'D:/mirror',
        options: { dir: 'D:/mirror' },
      },
      appliedPlugins: ['builtin.url-resolver'],
      errors: [],
    });

    const result = await addTorrentTask({
      requestBody: {
        body: {
          torrent: 'YmFzZTY0',
          uris: ['https://example.com/webseed'],
        },
      },
    } as unknown as Parameters<typeof addTorrentTask>[0]);

    expect(addParsedBtTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        uris: ['https://mirror.example.com/webseed'],
        saveDir: 'D:/mirror',
      }),
    );
    expect(result).toEqual(['g3']);
  });
});
