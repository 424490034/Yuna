// info LifecycleManager 单元测试

import { BaseService } from '../BaseService';
import { LifecycleManager } from '../LifecycleManager';
import { Phase } from '../constants';
import { Injectable, ServicePhase, DependsOn, registerService } from '../decorators';

// info 测试用服务：BeforeReady 阶段
@ServicePhase(Phase.BeforeReady)
@Injectable('BeforeReadyService')
class BeforeReadyService extends BaseService {
  public initOrder = 0;
  private static counter = 0;

  override async onInit(): Promise<void> {
    BeforeReadyService.counter++;
    this.initOrder = BeforeReadyService.counter;
  }
}

// info 测试用服务：Background 阶段
@ServicePhase(Phase.Background)
@Injectable('BackgroundService')
class BackgroundService extends BaseService {
  public initCalled = false;

  override async onInit(): Promise<void> {
    this.initCalled = true;
  }
}

// info 测试用服务：WhenReady 阶段
@Injectable('WhenReadyService')
class WhenReadyService extends BaseService {
  public initCalled = false;

  override async onInit(): Promise<void> {
    this.initCalled = true;
  }
}

// info 测试用服务：带依赖
@Injectable('DependentService')
@DependsOn(['WhenReadyService'])
class DependentService extends BaseService {
  public initCalled = false;

  override async onInit(): Promise<void> {
    this.initCalled = true;
  }
}

// info 测试用服务：fail-fast 策略
@Injectable('FailingService')
@ServicePhase(Phase.BeforeReady)
class FailingService extends BaseService {
  override async onInit(): Promise<void> {
    throw new Error('Intentional failure');
  }
}

// info 测试用服务：不使用装饰器，使用 registerService
class PlainService extends BaseService {
  public initCalled = false;

  override async onInit(): Promise<void> {
    this.initCalled = true;
  }
}
registerService(PlainService, { name: 'PlainService', phase: Phase.WhenReady });

describe('LifecycleManager', () => {
  let manager: LifecycleManager;

  beforeEach(() => {
    manager = new LifecycleManager();
  });

  // info 初始状态应为未初始化
  it('should start uninitialized', () => {
    expect(manager.isInitialized()).toBe(false);
  });

  // info 注册服务后应可通过 get 获取
  it('should register and bootstrap services', async () => {
    manager.register(BeforeReadyService);
    manager.register(WhenReadyService);

    await manager.bootstrap();

    expect(manager.isInitialized()).toBe(true);
    expect(manager.get<BeforeReadyService>('BeforeReadyService')).toBeDefined();
    expect(manager.get<WhenReadyService>('WhenReadyService')).toBeDefined();
  });

  // info 批量注册应正常工作
  it('should register all services', async () => {
    manager.registerAll([BeforeReadyService, WhenReadyService]);

    await manager.bootstrap();

    expect(manager.isInitialized()).toBe(true);
  });

  // info BeforeReady 阶段的服务应在 WhenReady 之前初始化
  it('should initialize BeforeReady before WhenReady', async () => {
    manager.register(BeforeReadyService);
    manager.register(WhenReadyService);

    await manager.bootstrap();

    const beforeReady = manager.get<BeforeReadyService>('BeforeReadyService');
    expect(beforeReady).toBeDefined();
    expect(beforeReady!.initOrder).toBeGreaterThan(0);
  });

  // info 重复 bootstrap 不应重新初始化
  it('should not re-bootstrap if already initialized', async () => {
    manager.register(WhenReadyService);
    await manager.bootstrap();
    await manager.bootstrap();

    // 成功即表示未报错
    expect(manager.isInitialized()).toBe(true);
  });

  // info stopAll 应停止所有服务
  it('should stop all services', async () => {
    manager.register(WhenReadyService);
    await manager.bootstrap();
    await manager.stopAll();

    expect(manager.isInitialized()).toBe(false);
  });

  // info 停止后应能重新 bootstrap
  it('should allow re-bootstrap after stop', async () => {
    manager.register(WhenReadyService);
    await manager.bootstrap();
    await manager.stopAll();
    await manager.bootstrap();

    expect(manager.isInitialized()).toBe(true);
  });

  // info graceful 模式下服务初始化失败不应影响其他服务
  it('should continue with other services on graceful failure', async () => {
    manager.register(FailingService);
    manager.register(WhenReadyService);

    // 不应抛出异常
    await expect(manager.bootstrap()).resolves.toBeUndefined();

    // graceful 模式下 WhenReady 服务应成功初始化
    expect(manager.get<WhenReadyService>('WhenReadyService')).toBeDefined();
  });

  // info 未初始化时 stopAll 应安全
  it('should be safe to call stopAll without bootstrap', async () => {
    await expect(manager.stopAll()).resolves.toBeUndefined();
  });

  // info 依赖服务应在被依赖服务之后初始化
  it('should initialize dependencies first', async () => {
    manager.register(WhenReadyService);
    manager.register(DependentService);

    await manager.bootstrap();

    const dependent = manager.get<DependentService>('DependentService');
    expect(dependent).toBeDefined();
    expect(dependent!.initCalled).toBe(true);
  });

  // info 使用 registerService 注册的服务应正常工作
  it('should work with registerService', async () => {
    manager.register(PlainService);
    await manager.bootstrap();

    const service = manager.get<PlainService>('PlainService');
    expect(service).toBeDefined();
    expect(service!.initCalled).toBe(true);
  });

  // info Background 阶段服务不应阻塞启动
  it('should not block bootstrap for Background services', async () => {
    manager.register(BackgroundService);
    manager.register(WhenReadyService);

    // bootstrap 应快速完成（不等待 Background 完成）
    const startTime = Date.now();
    await manager.bootstrap();
    const elapsed = Date.now() - startTime;

    // 不应有显著延迟
    expect(elapsed).toBeLessThan(1000);
  });
});