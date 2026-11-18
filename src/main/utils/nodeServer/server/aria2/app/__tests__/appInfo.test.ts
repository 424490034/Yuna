import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { shell } from 'electron';
import { Aria2Application } from '../../../../../aria2/Aria2Application';
import getAppInfo from '../getAppInfo';
import openAppFolder from '../openFolder';
import openExternalLink from '../openExternal';

jest.mock('node:fs', () => ({
  ...jest.requireActual('node:fs'),
  readFileSync: jest.fn(),
}));

jest.mock('node:fs/promises', () => ({
  ...jest.requireActual('node:fs/promises'),
  mkdir: jest.fn(),
}));

jest.mock('electron', () => ({
  app: {
    getVersion: () => '1.2.3',
    getName: () => 'Yuna',
    getPath: (key: string) => (key === 'logs' ? 'C:/logs' : 'C:/data'),
    getAppPath: () => 'C:/app',
  },
  shell: {
    openPath: jest.fn(),
    openExternal: jest.fn(),
  },
  nativeTheme: {
    shouldUseDarkColors: false,
  },
}));

jest.mock('../../../../../aria2/Aria2Application', () => ({
  Aria2Application: {
    configManager: {
      getUserConfig: jest.fn(),
    },
    context: {
      get: jest.fn(),
    },
  },
}));

jest.mock('../../../../../aria2/utils', () => ({
  getConfigBasePath: () => 'C:/data',
  getUserDataPath: () => 'C:/data',
  getSystemLogPath: () => 'C:/logs',
}));

/** 包元信息样例 */
const packageJson = JSON.stringify({
  license: 'MIT',
  homepage: 'https://example.com/project',
  repository: { type: 'git', url: 'https://example.com/project.git' },
  bugs: { url: 'https://example.com/project/issues' },
});

/** 构造请求 */
const buildRequest = (body: Record<string, unknown>) =>
  ({
    requestBody: { body },
    source: 'request',
    responseBody: {},
  }) as never;

describe('app info and open handlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (readFileSync as jest.Mock).mockReturnValue(packageJson);
    (mkdir as jest.Mock).mockResolvedValue(undefined);
    (shell.openPath as jest.Mock).mockResolvedValue('');
    (shell.openExternal as jest.Mock).mockResolvedValue(undefined);
    (
      Aria2Application.configManager?.getUserConfig as jest.Mock
    ).mockImplementation((key: string, fallback: unknown) =>
      key === 'update-channel' ? 'beta' : fallback,
    );
    (Aria2Application.context?.get as jest.Mock).mockImplementation(
      (key: string) => (key === 'log-path' ? 'C:/logs/main.log' : undefined),
    );
  });

  it('读取应用版本、通道、许可证与已定义链接', async () => {
    const result = await getAppInfo(buildRequest({}));

    expect(result.name).toBe('Yuna');
    expect(result.version).toBe('1.2.3');
    expect(result.channel).toBe('beta');
    expect(result.license).toBe('MIT');
    expect(result.links).toEqual({
      homepage: 'https://example.com/project',
      repository: 'https://example.com/project.git',
      issues: 'https://example.com/project/issues',
    });
    expect(result.paths.systemConfigFile).toBe(
      'C:\\data\\yuan-system.json',
    );
    expect(result.paths.logFile).toBe('C:/logs/main.log');
  });

  it('包元信息缺失时链接为空且提交未知', async () => {
    (readFileSync as jest.Mock).mockReturnValue('{}');

    const result = await getAppInfo(buildRequest({}));

    expect(result.license).toBeNull();
    expect(result.links).toEqual({
      homepage: null,
      repository: null,
      issues: null,
    });
    expect(result.commit).toBeNull();
  });

  it('打开日志目录并确保目录存在', async () => {
    const result = await openAppFolder(buildRequest({ target: 'logs' }));

    expect(mkdir).toHaveBeenCalledWith('C:/logs', { recursive: true });
    expect(shell.openPath).toHaveBeenCalledWith('C:/logs');
    expect(result).toEqual({
      target: 'logs',
      path: 'C:/logs',
      opened: true,
    });
  });

  it('打开用户数据目录失败时返回错误', async () => {
    (shell.openPath as jest.Mock).mockResolvedValue('permission denied');

    const result = await openAppFolder(buildRequest({ target: 'user-data' }));

    expect(shell.openPath).toHaveBeenCalledWith('C:/data');
    expect(result.opened).toBe(false);
    expect(result.error).toBe('permission denied');
  });

  it('拒绝非法目录目标', async () => {
    await expect(
      openAppFolder(buildRequest({ target: '../secret' })),
    ).rejects.toThrow('无效的目录目标');
    expect(shell.openPath).not.toHaveBeenCalled();
  });

  it('仅允许 HTTP/HTTPS 外部链接', async () => {
    const result = await openExternalLink(
      buildRequest({ url: 'https://example.com/docs' }),
    );
    expect(result.opened).toBe(true);
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com/docs');

    await expect(
      openExternalLink(buildRequest({ url: 'file:///C:/secret' })),
    ).rejects.toThrow('仅支持 HTTP/HTTPS 链接');
    await expect(
      openExternalLink(buildRequest({ url: 'not-a-url' })),
    ).rejects.toThrow('链接格式无效');
  });
});
