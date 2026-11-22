import { existsSync } from 'node:fs';
import Engine from '../Engine';
import type { SystemConfig, UserConfig } from '../ConfigManager';

jest.mock('node:fs', () => {
  const actual = jest.requireActual<typeof import('node:fs')>('node:fs');
  return {
    ...actual,
    existsSync: jest.fn(),
  };
});

jest.mock('../../utils/index', () => ({
  getEnginePidPath: jest.fn(() => '/tmp/engine.pid'),
  getAria2BinPath: jest.fn(() => '/opt/aria2/aria2c'),
  getAria2ConfPath: jest.fn(() => '/opt/aria2/aria2.conf'),
  getAria2CaCertPath: jest.fn(() => '/opt/aria2/ca-bundle.crt'),
  getSessionPath: jest.fn(() => '/tmp/download.session'),
  getUserDataPath: jest.fn(() => '/tmp/user-data'),
  transformConfig: jest.fn((config: Record<string, unknown>) =>
    Object.entries(config).map(([key, value]) => `--${key}=${String(value)}`),
  ),
}));

const mockedExistsSync = existsSync as jest.MockedFunction<typeof existsSync>;

/**
 * 创建最小引擎实例
 * @returns 引擎实例
 */
const createEngine = (): Engine =>
  new Engine({
    systemConfig: {} as SystemConfig,
    userConfig: {} as UserConfig,
  });

describe('Engine 启动参数', () => {
  beforeEach(() => {
    mockedExistsSync.mockReset();
    mockedExistsSync.mockReturnValue(true);
  });

  it('注入随包 CA 证书链', () => {
    const args = createEngine().getStartArgs();

    expect(args).toContain('--ca-certificate=/opt/aria2/ca-bundle.crt');
  });

  it('CA 证书缺失时拒绝启动', () => {
    mockedExistsSync.mockReturnValueOnce(true).mockReturnValueOnce(false);

    expect(() => createEngine().getStartArgs()).toThrow(
      'Aria2 CA 证书缺失：/opt/aria2/ca-bundle.crt',
    );
  });
});
