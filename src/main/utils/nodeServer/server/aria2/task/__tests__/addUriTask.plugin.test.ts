import addUriTask from '../addUriTask';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import { applyBeforeCreatePluginHooks } from '../../../../../downloadPlugins';
import { findBtOutputConflict } from '../../../../../aria2/task/btOutputConflict';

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

jest.mock('../../../../../aria2/task/btOutputConflict', () => ({
  assertNoBtStorageOperationOverlap: jest.fn().mockResolvedValue(undefined),
  findBtOutputConflict: jest.fn().mockResolvedValue(null),
}));

jest.mock('../../../../../aria2/task/btOutputReservation', () => ({
  withBtOutputAdmission: (
    _directories: unknown,
    run: () => Promise<unknown>,
  ) => run(),
  reserveBtOutput: jest.fn(() => ''),
  attachBtOutputGid: jest.fn(),
  releaseBtOutputReservation: jest.fn(),
}));

jest.mock('../../../../../aria2/task/magnetMetadataRuntime', () => ({
  getMagnetMetadataManager: () => ({
    submit: jest.fn(),
    finalize: jest.fn(),
  }),
}));

jest.mock('../../../../../aria2/task/magnetMetadataOptions', () => ({
  readMagnetMetadataSettings: jest.fn(() => ({})),
}));

jest.mock('../../../../../aria2/task/magnetMetadataProvider', () => ({
  setMagnetMetadataProviders: jest.fn(),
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

describe('addUriTask plugin integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    engineClient.addUri.mockResolvedValue(['g1']);
  });

  it('将插件改写后的链接、文件名与保存目录交给引擎', async () => {
    applyHooks.mockResolvedValue({
      request: {
        taskType: 'uri',
        uris: ['https://mirror.example.com/file.bin'],
        outs: ['mirror-file.bin'],
        saveDir: 'D:/mirror',
        options: { dir: 'D:/mirror' },
      },
      appliedPlugins: ['builtin.url-resolver'],
      errors: [],
    });

    const result = await addUriTask({
      requestBody: {
        body: {
          uris: ['https://example.com/file.bin'],
          options: { dir: 'D:/origin' },
        },
      },
    } as unknown as Parameters<typeof addUriTask>[0]);

    expect(applyHooks).toHaveBeenCalledWith(
      expect.objectContaining({
        taskType: 'uri',
        uris: ['https://example.com/file.bin'],
        saveDir: 'D:/origin',
      }),
    );
    expect(engineClient.addUri).toHaveBeenCalledWith({
      uris: ['https://mirror.example.com/file.bin'],
      outs: ['mirror-file.bin'],
      options: { dir: 'D:/mirror' },
    });
    expect(result).toEqual(['g1']);
  });

  it('同名文件冲突时自动改名为 Chrome 风格 (1)', async () => {
    applyHooks.mockResolvedValue({
      request: {
        taskType: 'uri',
        uris: ['https://example.com/file.bin'],
        outs: ['file.bin'],
        saveDir: 'D:/dl',
        options: { dir: 'D:/dl' },
      },
      appliedPlugins: [],
      errors: [],
    });
    (findBtOutputConflict as jest.Mock).mockImplementation(
      async (_dir: string, name: string) =>
        name === 'file.bin'
          ? { reason: 'existing-files', existingPath: 'D:/dl/file.bin' }
          : null,
    );

    const result = await addUriTask({
      requestBody: {
        body: {
          uris: ['https://example.com/file.bin'],
          outs: ['file.bin'],
          options: { dir: 'D:/dl' },
        },
      },
    } as unknown as Parameters<typeof addUriTask>[0]);

    // info 提交给引擎的是改名后的文件名，不再抛冲突错误
    expect(engineClient.addUri).toHaveBeenCalledWith({
      uris: ['https://example.com/file.bin'],
      outs: ['file (1).bin'],
      options: { dir: 'D:/dl' },
    });
    expect(result).toEqual(['g1']);
  });
});
