import { Aria2Application } from '../../../../../aria2/Aria2Application';
import getAdvancedInfo from '../getInfo';
import revealRpcSecret from '../revealRpcSecret';
import resetRpcSecret from '../resetRpcSecret';

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: {
      getSystemConfig: jest.fn(),
      regenerateRpcSecret: jest.fn(),
    },
    engine: {
      getCapabilities: jest.fn(),
      getSqliteDbPath: jest.fn(),
    },
    context: {
      get: jest.fn(),
    },
    getEnginePersistenceSettings: jest.fn(),
    isRunning: jest.fn(),
    restartEngine: jest.fn(),
  },
}));

jest.mock('../../app/appPaths', () => ({
  resolveAppPaths: jest.fn(() => ({
    userDataPath: 'C:/data',
    settingsFolder: 'C:/data',
    systemConfigFile: 'C:/data/yuan-system.json',
    userConfigFile: 'C:/data/yuan-user.json',
    logFolder: 'C:/logs',
    logFile: 'C:/logs/main.log',
  })),
}));

/** 测试请求 */
const request = {
  requestBody: { body: {} },
  source: 'request',
  responseBody: {},
} as never;

/** 读取配置管理器 mock */
const configManager = Aria2Application.configManager as NonNullable<
  typeof Aria2Application.configManager
>;

describe('advanced handlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (configManager.getSystemConfig as jest.Mock).mockReturnValue(
      '0123456789abcdef0123456789abcdef',
    );
    (
      Aria2Application.getEnginePersistenceSettings as jest.Mock
    ).mockReturnValue({
      sqlite3Persistence: true,
      sqlite3DbPath: '',
      sqlite3HistoryLimit: 250,
      sessionSaveInterval: 15,
    });
    (
      Aria2Application.engine?.getCapabilities as jest.Mock
    ).mockReturnValue({ hasSqlitePersistence: true });
    (
      Aria2Application.engine?.getSqliteDbPath as jest.Mock
    ).mockReturnValue('C:/data/aria2.db');
    (Aria2Application.isRunning as jest.Mock).mockReturnValue(true);
    (Aria2Application.restartEngine as jest.Mock).mockResolvedValue(undefined);
    (Aria2Application.context?.get as jest.Mock).mockImplementation(
      (key: string) => {
        if (key === 'log-path') {
          return 'C:/logs/main.log';
        }
        if (key === 'aria2-conf-path') {
          return 'C:/engine/aria2.conf';
        }
        return undefined;
      },
    );
  });

  it('高级信息仅返回密钥掩码与持久化路径', async () => {
    const result = await getAdvancedInfo(request);

    expect(result.rpcSecret.configured).toBe(true);
    expect(result.rpcSecret.masked).toBe('••••••••••••');
    expect(result.rpcSecret).not.toHaveProperty('secret');
    expect(result.persistence).toEqual({
      enabled: true,
      historyLimit: 250,
      supported: true,
      dbPath: 'C:/data/aria2.db',
    });
    expect(result.paths.engineConfigFile).toBe('C:/engine/aria2.conf');
    expect(result.paths.systemConfigFile).toBe('C:/data/yuan-system.json');
  });

  it('查看密钥返回明文且未配置时报错', async () => {
    await expect(revealRpcSecret(request)).resolves.toEqual({
      secret: '0123456789abcdef0123456789abcdef',
    });

    (configManager.getSystemConfig as jest.Mock).mockReturnValue('');
    await expect(revealRpcSecret(request)).rejects.toThrow('RPC 密钥尚未配置');
  });

  it('重置密钥持久化后重启引擎且不返回明文', async () => {
    const nextSecret = 'fedcba9876543210fedcba9876543210';
    (configManager.regenerateRpcSecret as jest.Mock).mockReturnValue(
      nextSecret,
    );

    const result = await resetRpcSecret(request);

    expect(configManager.regenerateRpcSecret).toHaveBeenCalledTimes(1);
    expect(Aria2Application.restartEngine).toHaveBeenCalledTimes(1);
    expect(result.configured).toBe(true);
    expect(result.masked).toBe('••••••••••••');
    expect(result.restartRequired).toBe(false);
    expect(JSON.stringify(result)).not.toContain(nextSecret);
  });

  it('引擎未运行时重置只落盘并提示下次启动生效', async () => {
    (configManager.regenerateRpcSecret as jest.Mock).mockReturnValue(
      'fedcba9876543210fedcba9876543210',
    );
    (Aria2Application.isRunning as jest.Mock).mockReturnValue(false);

    const result = await resetRpcSecret(request);

    expect(Aria2Application.restartEngine).not.toHaveBeenCalled();
    expect(result.restartRequired).toBe(true);
  });
});
