import { Aria2Application } from '../../../../../aria2/Aria2Application';
import saveEnginePersistence from '../saveEnginePersistence';

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: {
      setUserConfig: jest.fn(),
    },
    engine: {
      getCapabilities: jest.fn(),
      setPersistenceSettings: jest.fn(),
    },
    getEnginePersistenceSettings: jest.fn(),
    isRunning: jest.fn(),
    restartEngine: jest.fn(),
  },
}));

/** 构造请求 */
const buildRequest = (enabled: boolean, historyLimit: number) =>
  ({
    requestBody: { body: { enabled, historyLimit } },
    source: 'request',
    responseBody: {},
  }) as never;

describe('saveEnginePersistence handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (
      Aria2Application.getEnginePersistenceSettings as jest.Mock
    ).mockReturnValue({
      sqlite3Persistence: true,
      sqlite3DbPath: '',
      sqlite3HistoryLimit: -1,
      sessionSaveInterval: 15,
    });
    (
      Aria2Application.engine?.getCapabilities as jest.Mock
    ).mockReturnValue({ hasSqlitePersistence: true });
    (Aria2Application.isRunning as jest.Mock).mockReturnValue(true);
    (Aria2Application.restartEngine as jest.Mock).mockResolvedValue(undefined);
  });

  it('保存设置并重启运行中的引擎', async () => {
    const result = await saveEnginePersistence(buildRequest(false, 1200));

    expect(Aria2Application.configManager?.setUserConfig).toHaveBeenCalledWith({
      'engine-sqlite3-persistence': false,
      'engine-sqlite3-history-limit': 1200,
    });
    expect(Aria2Application.engine?.setPersistenceSettings).toHaveBeenCalledWith({
      sqlite3Persistence: false,
      sqlite3DbPath: '',
      sqlite3HistoryLimit: 1200,
      sessionSaveInterval: 15,
    });
    expect(Aria2Application.restartEngine).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ enabled: false, historyLimit: 1200, applied: true });
  });

  it('引擎未运行时只持久化不重启', async () => {
    (Aria2Application.isRunning as jest.Mock).mockReturnValue(false);

    const result = await saveEnginePersistence(buildRequest(true, -1));

    expect(Aria2Application.restartEngine).not.toHaveBeenCalled();
    expect(result.applied).toBe(false);
  });

  it('拒绝非法历史记录上限', async () => {
    await expect(
      saveEnginePersistence(buildRequest(true, 1.5)),
    ).rejects.toThrow('历史记录上限必须为整数');
    await expect(
      saveEnginePersistence(buildRequest(true, 1_000_001)),
    ).rejects.toThrow('历史记录上限必须在');
    expect(Aria2Application.configManager?.setUserConfig).not.toHaveBeenCalled();
  });

  it('引擎不支持时拒绝开启持久化', async () => {
    (
      Aria2Application.engine?.getCapabilities as jest.Mock
    ).mockReturnValue({ hasSqlitePersistence: false });

    await expect(saveEnginePersistence(buildRequest(true, 10))).rejects.toThrow(
      '当前引擎不支持 SQLite 持久化',
    );
  });
});
