import { Aria2Application } from '../../../../aria2/Aria2Application';
import {
  DEFAULT_APP_SETTINGS,
  toConfigPatch,
  type AppSettingsSnapshot,
} from '../../../../appSettings/config';
import { setOpenAtLogin } from '../../../../appSettings/runtime';
import saveAppSettings from '../save';

/** 当前配置记录 */
let configRecord: Record<string, unknown> = {};

jest.mock('../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: {
      getUserConfig: jest.fn((key: string, fallback: unknown) =>
        key in configRecord ? configRecord[key] : fallback,
      ),
      setUserConfig: jest.fn(),
    },
  },
}));

jest.mock('../../../../appSettings/runtime', () => ({
  setOpenAtLogin: jest.fn(),
}));

jest.mock('../../../../tray', () => ({
  applyTrayTheme: jest.fn(),
}));

jest.mock('../../../../tray/status', () => ({
  setTraySpeedText: jest.fn(),
}));

jest.mock('../../../mainWindow', () => ({
  __esModule: true,
  default: { getMainWindow: () => null },
}));

/** 配置管理器模拟句柄 */
const managerMock = Aria2Application.configManager as unknown as {
  getUserConfig: jest.Mock;
  setUserConfig: jest.Mock;
};

/** 开机启动模拟句柄 */
const openAtLoginMock = setOpenAtLogin as unknown as jest.Mock;

/** 构建设置 */
const buildSettings = (
  overrides: Partial<AppSettingsSnapshot> = {},
): AppSettingsSnapshot => ({ ...DEFAULT_APP_SETTINGS, ...overrides });

describe('保存应用设置接口', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    configRecord = toConfigPatch(buildSettings());
  });

  it('持久化设置并同步开机启动', async () => {
    const response = await saveAppSettings({
      requestBody: {
        body: { settings: { openAtLogin: true, closeAction: 'tray' } },
      },
    } as never);

    expect(response.settings.openAtLogin).toBe(true);
    expect(response.settings.closeAction).toBe('tray');
    expect(response.restartRequired).toBe(false);
    expect(openAtLoginMock).toHaveBeenCalledWith(true, expect.anything());
    expect(managerMock.setUserConfig).toHaveBeenCalledWith(
      'close-action',
      'tray',
    );
  });

  it('硬件加速变化返回需要重启', async () => {
    const response = await saveAppSettings({
      requestBody: { body: { settings: { hardwareAcceleration: false } } },
    } as never);

    expect(response.settings.hardwareAcceleration).toBe(false);
    expect(response.restartRequired).toBe(true);
  });

  it('拒绝非法设置参数', async () => {
    await expect(
      saveAppSettings({
        requestBody: { body: { settings: { closeAction: 'hide' } } },
      } as never),
    ).rejects.toThrow('closeAction');
  });
});
