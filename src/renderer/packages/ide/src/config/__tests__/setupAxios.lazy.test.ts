/** P0-12：setupAxios 惰性初始化与幂等测试 */
// info 全局 setupTests 已将 axios-hooks 的 configure mock 掉，这里只验证初始化时机与次数

// info 显式标记为模块作用域，避免与同仓测试文件的全局辅助函数重名
export {};

// info mock axios：create 返回带拦截器与请求方法的可调用假实例，不发起真实网络
jest.mock('axios', () => {
  const instance = jest.fn((config: unknown) => Promise.resolve({ data: config }));
  Object.assign(instance, {
    defaults: {},
    interceptors: {
      request: { use: jest.fn() },
      response: { use: jest.fn() },
    },
    get: jest.fn(() => Promise.resolve({ data: null })),
    post: jest.fn(() => Promise.resolve({ data: null })),
  });
  return {
    __esModule: true,
    default: { create: jest.fn(() => instance) },
    // info AxiosError 仅作类型使用，运行时补一个占位类以兼容可能的运行时引用
    AxiosError: class AxiosError extends Error {},
  };
});

/** 安装 window.electron 访问探针，记录是否在模块加载期被访问 */
const installElectronProbe = (): {
  electronAccessed: jest.Mock;
  once: jest.Mock;
  invokeMessage: jest.Mock;
} => {
  const once = jest.fn();
  const invokeMessage = jest.fn(() => Promise.resolve(false));
  const electronAccessed = jest.fn();
  Object.defineProperty(window, 'electron', {
    configurable: true,
    get: () => {
      electronAccessed();
      return { ipcRenderer: { once, invokeMessage } };
    },
  });
  return { electronAccessed, once, invokeMessage };
};

/** 清理 window.electron，避免用例间状态串扰 */
const cleanupElectron = (): void => {
  delete (window as unknown as { electron?: unknown }).electron;
};

/** 重新加载模块，获得干净的单例状态 */
const loadSetupAxios = (): typeof import('../setupAxios') =>
  jest.requireActual<typeof import('../setupAxios')>('../setupAxios');

/** 重新加载 utils/request，获得干净的 request 引用 */
const loadRequest = (): typeof import('../../utils/request') =>
  jest.requireActual<typeof import('../../utils/request')>(
    '../../utils/request',
  );

/** 获取当前模块注册表中的 axios mock（与 setupAxios 内部使用同一份） */
const getAxiosMock = (): typeof import('axios') =>
  jest.requireMock<typeof import('axios')>('axios');

/** 获取当前模块注册表中的 axios-hooks mock（与 setupAxios 内部使用同一份） */
const getAxiosHooksMock = (): typeof import('axios-hooks') =>
  jest.requireMock<typeof import('axios-hooks')>('axios-hooks');

describe('setupAxios 惰性初始化', () => {
  beforeEach(() => {
    cleanupElectron();
    jest.resetModules();
  });

  afterEach(() => {
    cleanupElectron();
  });

  it('导入 setupAxios 不创建实例、不访问 IPC', () => {
    const probe = installElectronProbe();

    loadSetupAxios();

    expect(getAxiosMock().default.create).not.toHaveBeenCalled();
    expect(probe.electronAccessed).not.toHaveBeenCalled();
    expect(probe.once).not.toHaveBeenCalled();
    expect(probe.invokeMessage).not.toHaveBeenCalled();
  });

  it('读取 utils/request 的 request 不触发初始化', () => {
    const probe = installElectronProbe();

    const { request } = loadRequest();

    expect(request).toBeDefined();
    expect(getAxiosMock().default.create).not.toHaveBeenCalled();
    expect(probe.electronAccessed).not.toHaveBeenCalled();
  });

  it('首次访问 axiosInstance.get 只创建一次实例并安装两个拦截器', () => {
    const probe = installElectronProbe();
    const setup = loadSetupAxios();

    // info 属性访问触发 Proxy 的 get trap，进而惰性初始化
    void setup.axiosInstance.get;

    const instance = setup.ensureAxios();

    expect(getAxiosMock().default.create).toHaveBeenCalledTimes(1);
    expect(instance.interceptors.response.use).toHaveBeenCalledTimes(1);
    expect(instance.interceptors.request.use).toHaveBeenCalledTimes(1);
    // info 就绪门禁已移除：初始化不再注册 backend:ready / 查询 backend:is-ready
    expect(probe.once).not.toHaveBeenCalled();
    expect(probe.invokeMessage).not.toHaveBeenCalled();

    // info 第二次访问不再创建新实例
    void setup.axiosInstance.get;

    expect(getAxiosMock().default.create).toHaveBeenCalledTimes(1);
  });

  it('ensureAxios 连续调用 3 次只创建一个实例', () => {
    const setup = loadSetupAxios();

    const first = setup.ensureAxios();
    setup.ensureAxios();
    const third = setup.ensureAxios();

    expect(first).toBe(third);
    expect(getAxiosMock().default.create).toHaveBeenCalledTimes(1);
  });

  it('has 属性探测同样会确保初始化', () => {
    const setup = loadSetupAxios();

    const hasDefaults = 'defaults' in setup.axiosInstance;

    expect(hasDefaults).toBe(true);
    expect(getAxiosMock().default.create).toHaveBeenCalledTimes(1);
  });

  it('axiosInstance 保持可调用，调用时初始化并委托真实实例', async () => {
    const setup = loadSetupAxios();

    expect(typeof setup.axiosInstance).toBe('function');

    const callable = setup.axiosInstance as unknown as (config: {
      url: string;
    }) => Promise<unknown>;
    const result = await callable({ url: '/delegate' });

    expect(getAxiosMock().default.create).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ data: { url: '/delegate' } });

    const instance = setup.ensureAxios() as unknown as jest.Mock;
    expect(instance).toHaveBeenCalledWith({ url: '/delegate' });
  });

  it('ensureAxios 不注册 axios-hooks，setupIdeAxios 只注册一次真实实例', () => {
    const setup = loadSetupAxios();
    const hooks = getAxiosHooksMock();

    const instance = setup.ensureAxios();
    expect(hooks.configure).not.toHaveBeenCalled();

    setup.setupIdeAxios();
    setup.setupIdeAxios();

    expect(hooks.configure).toHaveBeenCalledTimes(1);
    expect(hooks.configure).toHaveBeenCalledWith({
      axios: instance,
      cache: false,
    });
  });

  it('并发发起 get 与 post 只初始化一次', async () => {
    const setup = loadSetupAxios();

    await Promise.all([
      setup.axiosInstance.get('/ping'),
      setup.axiosInstance.post('/ping', {}),
    ]);

    expect(getAxiosMock().default.create).toHaveBeenCalledTimes(1);

    const instance = setup.ensureAxios();

    expect(instance.interceptors.response.use).toHaveBeenCalledTimes(1);
    expect(instance.interceptors.request.use).toHaveBeenCalledTimes(1);
  });
});
