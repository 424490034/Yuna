/**
 * idePageUrl 用例：IDE 页面地址必须落在 HTTP origin 上。
 *
 * 打包态页面走 nodeServer 静态托管（插件客户端的相对请求与同域语义依赖 http origin），
 * dev 态走 Vite；两者路径结构一致，仅端口来源不同。
 */

/** 原始 PORT 环境变量（用例后还原，避免污染其他用例） */
const originalPort = process.env.PORT;

/**
 * 在独立模块世代内加载被测模块（隔离 isDevelopment 与端口状态）
 *
 * @param isDev 是否开发态
 * @param listenPort 打包态实际监听端口
 * @returns 地址构造函数
 */
async function loadResolver(
  isDev: boolean,
  listenPort = 14520,
): Promise<typeof import('../idePageUrl')> {
  jest.resetModules();
  jest.doMock('../../../../config/config', () => ({ isDevelopment: isDev }));
  // info 端口与地址构造函数必须落在同一模块世代，否则读到的是另一个 servePort 实例
  const servePort = await import('../../../nodeServer/servePort');
  servePort.setNodeServePort(listenPort);
  return import('../idePageUrl');
}

afterEach(() => {
  if (originalPort === undefined) {
    delete process.env.PORT;
  } else {
    process.env.PORT = originalPort;
  }
  jest.resetModules();
});

describe('resolveIdePackagePageUrl', () => {
  it('打包态按 nodeServer 实际端口构造 IDE 页面地址', async () => {
    const { resolveIdePackagePageUrl } = await loadResolver(false, 24680);
    expect(resolveIdePackagePageUrl()).toBe('http://127.0.0.1:24680/packages/ide/ide.html');
  });

  it('打包态 osa 入口走同目录的独立页面', async () => {
    const { resolveIdePackagePageUrl } = await loadResolver(false, 14520);
    expect(resolveIdePackagePageUrl('osa')).toBe('http://127.0.0.1:14520/packages/osa/osa.html');
  });

  it('开发态按 Vite 端口构造页面地址', async () => {
    process.env.PORT = '4321';
    const { resolveIdePackagePageUrl } = await loadResolver(true);
    expect(resolveIdePackagePageUrl()).toBe('http://127.0.0.1:4321/packages/ide/ide.html');
  });
});

describe('waitForIdePageOrigin', () => {
  it('打包态等待 nodeServer 监听成功后再放行页面加载', async () => {
    jest.resetModules();
    jest.doMock('../../../../config/config', () => ({ isDevelopment: false }));
    // info 页面源就绪判定与服务端口必须落在同一模块世代
    const servePort = await import('../../../nodeServer/servePort');
    const { waitForIdePageOrigin } = await import('../idePageUrl');

    let settled = false;
    const pending = waitForIdePageOrigin().then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    servePort.setNodeServePort(15001);
    await pending;
    expect(settled).toBe(true);
  });

  it('开发态无需等待（Electron 启动时 Vite 已就绪）', async () => {
    jest.resetModules();
    jest.doMock('../../../../config/config', () => ({ isDevelopment: true }));
    const { waitForIdePageOrigin } = await import('../idePageUrl');
    await expect(waitForIdePageOrigin()).resolves.toBe(true);
  });
});
