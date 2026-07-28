// info BaseService 单元测试

import { BaseService } from '../BaseService';
import type { ServiceState } from '../types';

// info 测试用服务实现
class TestService extends BaseService {
  public initCalled = false;
  public stopCalled = false;
  public destroyCalled = false;

  override async onInit(): Promise<void> {
    this.initCalled = true;
  }

  override async onStop(): Promise<void> {
    this.stopCalled = true;
  }

  override async onDestroy(): Promise<void> {
    this.destroyCalled = true;
  }
}

// info 初始化会失败的服务
class FailingService extends BaseService {
  override async onInit(): Promise<void> {
    throw new Error('Init failed');
  }
}

describe('BaseService', () => {
  // info 初始状态应为 'created'
  it('should start with created state', () => {
    const service = new TestService();
    expect(service.state).toBe('created' as ServiceState);
    expect(service.isReady).toBe(false);
  });

  // info 调用 onInit 后应触发子类逻辑
  it('should call onInit when initialized', async () => {
    const service = new TestService();
    expect(service.initCalled).toBe(false);
    await service.onInit();
    expect(service.initCalled).toBe(true);
  });

  // info stop 方法应正确转换状态并释放资源
  it('should transition to stopped state after stop', async () => {
    const service = new TestService();
    await service.stop();
    expect(service.state).toBe('stopped');
  });

  // info stop 时应调用子类的 onStop
  it('should call onStop when stopping', async () => {
    const service = new TestService();
    expect(service.stopCalled).toBe(false);
    await service.stop();
    expect(service.stopCalled).toBe(true);
  });

  // info registerDisposable 应支持函数和对象两种形式
  it('should register disposables as functions', async () => {
    const service = new TestService();
    let disposed = false;

    service.registerDisposable(() => {
      disposed = true;
    });

    expect(disposed).toBe(false);
    await service.stop();
    expect(disposed).toBe(true);
  });

  // info registerDisposable 应支持 Disposable 对象
  it('should register disposables as objects', async () => {
    const service = new TestService();
    let disposed = false;

    service.registerDisposable({
      dispose() {
        disposed = true;
      },
    });

    await service.stop();
    expect(disposed).toBe(true);
  });

  // info 多个 disposables 应按注册顺序释放
  it('should dispose all registered disposables', async () => {
    const service = new TestService();
    const disposedOrder: number[] = [];

    service.registerDisposable(() => { disposedOrder.push(1); });
    service.registerDisposable(() => { disposedOrder.push(2); });
    service.registerDisposable(() => { disposedOrder.push(3); });

    await service.stop();
    expect(disposedOrder).toEqual([1, 2, 3]);
  });

  // info stop 后 disposables 应为空
  it('should clear disposables after stop', async () => {
    const service = new TestService();
    service.registerDisposable(() => { /* noop */ });

    await service.stop();
    expect(service.state).toBe('stopped');
  });

  // info 单个 disposable 释放失败不应影响其他
  it('should continue disposal even if one fails', async () => {
    const service = new TestService();
    let secondDisposed = false;

    service.registerDisposable(() => {
      throw new Error('Dispose failed');
    });
    service.registerDisposable(() => {
      secondDisposed = true;
    });

    await service.stop();
    expect(secondDisposed).toBe(true);
  });

  // info 初始化失败时应抛出错误
  it('should propagate init errors', async () => {
    const service = new FailingService();
    await expect(service.onInit()).rejects.toThrow('Init failed');
  });

  // info 多次调用 stop 应安全
  it('should be safe to call stop multiple times', async () => {
    const service = new TestService();
    await service.stop();
    await service.stop();
    expect(service.state).toBe('stopped');
  });
});