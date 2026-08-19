// backendReady 后端就绪单例的单元测试

// 重新加载模块，避免单例状态跨用例污染
const loadBackendReady = async (): Promise<typeof import('../backendReady')> => {
  jest.resetModules();
  return (await import('../backendReady')) as typeof import('../backendReady');
};

describe('backendReady 后端就绪单例测试', () => {
  it('期望初始未就绪,当单例首次加载时', async () => {
    const { isBackendReady } = await loadBackendReady();
    expect(isBackendReady()).toBe(false);
  });

  it('期望 wait 在标记就绪后 resolve,当未就绪时等待', async () => {
    const { markBackendReady, waitBackendReady, isBackendReady } =
      await loadBackendReady();
    const spy = jest.fn();
    void waitBackendReady(1000).then(spy);
    expect(spy).not.toHaveBeenCalled();
    markBackendReady();
    // 清空微任务队列，等待已注册的 then 回调执行
    await Promise.resolve();
    await Promise.resolve();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(isBackendReady()).toBe(true);
  });

  it('期望所有等待者均在标记就绪后收到通知', async () => {
    const { markBackendReady, waitBackendReady } = await loadBackendReady();
    const spy = jest.fn();
    void waitBackendReady(1000).then(spy);
    void waitBackendReady(1000).then(spy);
    markBackendReady();
    await Promise.resolve();
    await Promise.resolve();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('期望 wait 立即 resolve,当已就绪时', async () => {
    const { markBackendReady, waitBackendReady } = await loadBackendReady();
    markBackendReady();
    const result = await waitBackendReady(1000);
    expect(result).toBeUndefined();
  });

  it('期望重复标记就绪仅首次生效', async () => {
    const { markBackendReady, waitBackendReady, isBackendReady } =
      await loadBackendReady();
    markBackendReady();
    markBackendReady();
    expect(isBackendReady()).toBe(true);
    // 就绪状态保持，wait 始终立即返回
    await expect(waitBackendReady(1000)).resolves.toBeUndefined();
  });

  it('期望 wait 超时后自动放行,当后端迟迟不就绪时', async () => {
    const { waitBackendReady, isBackendReady } = await loadBackendReady();
    const result = await waitBackendReady(20);
    expect(result).toBeUndefined();
    // 超时仅放行请求，不改变就绪状态
    expect(isBackendReady()).toBe(false);
  });
});
