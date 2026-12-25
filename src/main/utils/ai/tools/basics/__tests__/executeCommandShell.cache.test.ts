// info shell 配置缓存与 PowerShell 启动环境测试
jest.mock('../../../../shell', () => ({
  resolvePowerShellPath: jest.fn(
    () => 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
  ),
  resolveShellFromPath: jest.fn(() => undefined),
}));

import {
  getShellConfig,
  resetShellConfigCacheForTest,
  withPowerShellStartupEnvironment,
} from '../executeCommandShell';
import {
  resolvePowerShellPath,
  resolveShellFromPath,
} from '../../../../shell';

/** 模拟指定运行平台执行测试 */
function withPlatform(platform: string, fn: () => void): void {
  const original = process.platform;
  Object.defineProperty(process, 'platform', { value: platform });
  try {
    fn();
  } finally {
    Object.defineProperty(process, 'platform', { value: original });
  }
}

describe('getShellConfig 缓存', () => {
  const originalPath = process.env.PATH;

  beforeEach(() => {
    resetShellConfigCacheForTest();
    jest.mocked(resolvePowerShellPath).mockClear();
    jest.mocked(resolveShellFromPath).mockClear();
    process.env.PATH = originalPath;
  });

  afterEach(() => {
    resetShellConfigCacheForTest();
    process.env.PATH = originalPath;
  });

  it('相同环境重复查询不再逐条探测 shell 路径', () => {
    withPlatform('win32', () => {
      const first = getShellConfig();
      const second = getShellConfig();
      expect(first).toEqual(second);
      expect(resolvePowerShellPath).toHaveBeenCalledTimes(1);
    });
  });

  it('PATH 变化后重新解析并刷新缓存', () => {
    withPlatform('win32', () => {
      getShellConfig();
      process.env.PATH = `${originalPath ?? ''};C:\\yuna-extra-path`;
      getShellConfig();
      expect(resolvePowerShellPath).toHaveBeenCalledTimes(2);
    });
  });

  it('返回值可独立修改启动参数而不影响缓存', () => {
    withPlatform('win32', () => {
      const first = getShellConfig();
      first.args.push('mutated');
      const second = getShellConfig();
      expect(second.args).not.toContain('mutated');
      expect(resolvePowerShellPath).toHaveBeenCalledTimes(1);
    });
  });
});

describe('withPowerShellStartupEnvironment', () => {
  it('默认关闭 PowerShell 遥测与更新检查且不修改入参', () => {
    withPlatform('win32', () => {
      const env = { Path: 'C:\\tools' };
      const result = withPowerShellStartupEnvironment(
        env,
        'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
      );
      expect(result).toMatchObject({
        POWERSHELL_TELEMETRY_OPTOUT: '1',
        POWERSHELL_UPDATECHECK: 'Off',
      });
      expect(env).toEqual({ Path: 'C:\\tools' });
    });
  });

  it('保留调用方显式设置', () => {
    withPlatform('win32', () => {
      const env = {
        POWERSHELL_TELEMETRY_OPTOUT: '0',
        POWERSHELL_UPDATECHECK: 'Latest',
      };
      expect(
        withPowerShellStartupEnvironment(
          env,
          'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
        ),
      ).toBe(env);
    });
  });

  it('非 PowerShell 与非 Windows 环境不注入变量', () => {
    withPlatform('win32', () => {
      const env = { Path: 'C:\\tools' };
      expect(withPowerShellStartupEnvironment(env, 'C:\\Windows\\cmd.exe')).toBe(
        env,
      );
    });
    withPlatform('linux', () => {
      const env = { PATH: '/usr/bin' };
      expect(
        withPowerShellStartupEnvironment(env, '/usr/bin/pwsh'),
      ).toBe(env);
    });
  });
});
