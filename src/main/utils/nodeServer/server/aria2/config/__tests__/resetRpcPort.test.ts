import { Aria2Application } from '../../../../../aria2/Aria2Application';
import { ENGINE_RPC_PORT } from '../../../../../aria2/shared/constants';
import resetRpcPort from '../resetRpcPort';

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: {
      setUserConfig: jest.fn(),
    },
    isRunning: jest.fn(),
    restartEngine: jest.fn(),
  },
}));

/** 请求上下文 mock */
const request = {
  requestBody: { body: {} },
  source: 'request',
  responseBody: {},
} as never;

/** 配置管理器 mock */
const configManager = Aria2Application.configManager as NonNullable<
  typeof Aria2Application.configManager
>;

describe('resetRpcPort', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (configManager.setUserConfig as jest.Mock).mockReturnValue(undefined);
    (Aria2Application.restartEngine as jest.Mock).mockResolvedValue(undefined);
  });

  it('引擎运行中恢复端口并立即重启', async () => {
    (Aria2Application.isRunning as jest.Mock).mockReturnValue(true);

    const result = await resetRpcPort(request);

    expect(configManager.setUserConfig).toHaveBeenCalledWith({
      'rpc-listen-port': ENGINE_RPC_PORT,
    });
    expect(Aria2Application.restartEngine).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ port: ENGINE_RPC_PORT, restarted: true });
  });

  it('引擎未运行时只保存配置', async () => {
    (Aria2Application.isRunning as jest.Mock).mockReturnValue(false);

    const result = await resetRpcPort(request);

    expect(configManager.setUserConfig).toHaveBeenCalledWith({
      'rpc-listen-port': ENGINE_RPC_PORT,
    });
    expect(Aria2Application.restartEngine).not.toHaveBeenCalled();
    expect(result).toEqual({ port: ENGINE_RPC_PORT, restarted: false });
  });
});
