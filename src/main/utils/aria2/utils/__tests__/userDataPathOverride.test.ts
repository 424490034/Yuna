/**
 * @jest-environment node
 */
import { PORTABLE_EXECUTABLE_DIR } from '../../shared/constants';

/** 模拟 Electron 运行时 */
jest.mock('../../../electronRuntime', () => {
  /** 模拟 getPath 返回值 */
  const getPath = jest.fn((name: string) =>
    name === 'appData' ? '/mock/appData' : '/mock/userData',
  );
  return {
    getElectronRuntime: () => ({ app: { isPackaged: false, getPath } }),
  };
});

/** 读取模拟的 app 对象 */
const readMockApp = () => {
  const runtime = jest.requireMock('../../../electronRuntime') as {
    getElectronRuntime: () => {
      app: { isPackaged: boolean; getPath: jest.Mock };
    };
  };
  return runtime.getElectronRuntime().app;
};

/** 隔离加载被测算模块（调用前需重置模块缓存） */
const loadUserDataModule = async (): Promise<typeof import('../index')> =>
  import('../index');

/** 原始启动参数 */
const originalArgv = [...process.argv];

describe('下载配置目录跟随显式 userData 接管', () => {
  beforeEach(() => {
    jest.resetModules();
    delete process.env.YUNA_DEBUG_USER_DATA;
    delete process.env.YUNA_PORTABLE_DIR;
    process.argv = [...originalArgv];
  });

  afterEach(() => {
    process.argv = [...originalArgv];
    delete process.env.YUNA_DEBUG_USER_DATA;
    delete process.env.YUNA_PORTABLE_DIR;
  });

  it('便携环境变量接管时使用 Electron userData', async () => {
    process.env.YUNA_PORTABLE_DIR = 'portable-data';
    const app = readMockApp();
    app.getPath.mockClear();
    const module = await loadUserDataModule();

    expect(module.getUserDataPath()).toBe('/mock/userData');
    expect(app.getPath).toHaveBeenCalledWith('userData');
  });

  it('调试环境变量接管时使用 Electron userData', async () => {
    process.env.YUNA_DEBUG_USER_DATA = 'debug-data';
    const app = readMockApp();
    app.getPath.mockClear();
    const module = await loadUserDataModule();

    expect(module.getUserDataPath()).toBe('/mock/userData');
    expect(app.getPath).toHaveBeenCalledWith('userData');
  });

  it('便携启动参数接管时使用 Electron userData', async () => {
    process.argv = [...originalArgv, '--portable'];
    const app = readMockApp();
    app.getPath.mockClear();
    const module = await loadUserDataModule();

    expect(module.getUserDataPath()).toBe('/mock/userData');
    expect(app.getPath).toHaveBeenCalledWith('userData');
  });

  it('未显式接管时保持既有下载目录', async () => {
    const app = readMockApp();
    app.getPath.mockClear();
    const module = await loadUserDataModule();

    expect(module.getUserDataPath()).toBe(PORTABLE_EXECUTABLE_DIR);
    expect(app.getPath).not.toHaveBeenCalledWith('userData');
  });
});
