/**
 * servePort 用例：nodeServer 监听就绪的等待面。
 *
 * 打包态 IDE 系列窗口必须在服务真正监听后再加载页面，否则首次加载会落到错误页；
 * 就绪等待面是全进程唯一收敛点，需保证「未监听时挂起、监听后放行」。
 */

/**
 * 在独立模块世代内加载被测模块（隔离模块级监听状态）
 *
 * @returns servePort 模块
 */
async function loadServePort(): Promise<typeof import('../servePort')> {
  jest.resetModules();
  return import('../servePort');
}

describe('whenNodeServeReady', () => {
  afterEach(() => {
    jest.resetModules();
  });

  it('未监听时挂起，监听成功后以实际端口放行', async () => {
    const servePort = await loadServePort();
    let resolvedPort: number | undefined;
    const pending = servePort.whenNodeServeReady().then((port) => {
      resolvedPort = port;
      return port;
    });

    // 微任务清空：仍应处于挂起状态
    await Promise.resolve();
    expect(resolvedPort).toBeUndefined();

    servePort.setNodeServePort(15001);
    await expect(pending).resolves.toBe(15001);
    expect(resolvedPort).toBe(15001);
  });

  it('已监听时立即返回实际端口', async () => {
    const servePort = await loadServePort();
    servePort.setNodeServePort(25002);
    await expect(servePort.whenNodeServeReady()).resolves.toBe(25002);
  });

  it('多个等待方同时放行', async () => {
    const servePort = await loadServePort();
    const waits = [servePort.whenNodeServeReady(), servePort.whenNodeServeReady()];
    servePort.setNodeServePort(25003);
    await expect(Promise.all(waits)).resolves.toEqual([25003, 25003]);
  });
});
