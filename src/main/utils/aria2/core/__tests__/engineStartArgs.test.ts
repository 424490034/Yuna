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

/** 引擎配置覆盖 */
interface EngineConfigOverrides {
  /** 系统配置覆盖 */
  systemConfig?: Partial<SystemConfig>;
  /** 用户配置覆盖 */
  userConfig?: Partial<UserConfig>;
}

/**
 * 创建最小引擎实例
 * @param overrides 配置覆盖
 * @returns 引擎实例
 */
const createEngine = (overrides: EngineConfigOverrides = {}): Engine =>
  new Engine({
    systemConfig: { ...overrides.systemConfig } as SystemConfig,
    userConfig: { ...overrides.userConfig } as UserConfig,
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

  it('普通下载不强制保留完成后控制文件', () => {
    const args = createEngine().getStartArgs();

    expect(args).toContain('--force-save=false');
  });

  it('保持做种时保留完成后控制文件', () => {
    const args = createEngine({
      userConfig: { 'keep-seeding': true },
    }).getStartArgs();

    expect(args).toContain('--force-save=true');
  });

  it('无限分享率时保留完成后控制文件', () => {
    const args = createEngine({
      systemConfig: { 'seed-ratio': 0 },
    }).getStartArgs();

    expect(args).toContain('--force-save=true');
  });
});
