// info ServiceContainer 单元测试

import { BaseService } from '../BaseService';
import { ServiceContainer } from '../ServiceContainer';

// info 测试用服务
class TestServiceA extends BaseService {
  override async onInit(): Promise<void> {
    // 空实现
  }
}

class TestServiceB extends BaseService {
  override async onInit(): Promise<void> {
    // 空实现
  }
}

describe('ServiceContainer', () => {
  let container: ServiceContainer;

  beforeEach(() => {
    container = new ServiceContainer();
  });

  // info 注册后应能获取服务名称
  it('should register a service constructor', () => {
    container.register(TestServiceA);
    expect(container.has('TestServiceA')).toBe(true);
    expect(container.getAllNames()).toContain('TestServiceA');
  });

  // info 重复注册应忽略
  it('should ignore duplicate registration', () => {
    container.register(TestServiceA);
    container.register(TestServiceA);
    const names = container.getAllNames();
    expect(names.filter((n) => n === 'TestServiceA').length).toBe(1);
  });

  // info 可注册多个服务
  it('should register multiple services', () => {
    container.register(TestServiceA);
    container.register(TestServiceB);

    const names = container.getAllNames();
    expect(names).toContain('TestServiceA');
    expect(names).toContain('TestServiceB');
    expect(names.length).toBe(2);
  });

  // info 创建实例应返回正确的类型
  it('should create service instance', async () => {
    container.register(TestServiceA);
    const instance = await container.createInstance('TestServiceA');

    expect(instance).toBeInstanceOf(TestServiceA);
    expect(instance).toBeInstanceOf(BaseService);
  });

  // info 创建实例后应缓存
  it('should cache created instances', async () => {
    container.register(TestServiceA);
    const instance1 = await container.createInstance('TestServiceA');
    const instance2 = await container.createInstance('TestServiceA');

    expect(instance1).toBe(instance2);
  });

  // info 获取未注册的服务应返回 undefined
  it('should return undefined for unregistered service', () => {
    const instance = container.getInstance('NonExistent');
    expect(instance).toBeUndefined();
  });

  // info 创建未注册的服务应抛出错误
  it('should throw when creating unregistered service', async () => {
    await expect(container.createInstance('NonExistent')).rejects.toThrow(
      'Service "NonExistent" not registered',
    );
  });

  // info 获取已创建的实例
  it('should get instance by name', async () => {
    container.register(TestServiceA);
    const created = await container.createInstance('TestServiceA');
    const retrieved = container.getInstance('TestServiceA');

    expect(retrieved).toBe(created);
  });

  // info getConstructor 应返回注册的构造函数
  it('should return registered constructor', () => {
    container.register(TestServiceA);
    const ctor = container.getConstructor('TestServiceA');

    expect(ctor).toBe(TestServiceA);
  });

  // info 获取未注册的构造函数应返回 undefined
  it('should return undefined for unregistered constructor', () => {
    const ctor = container.getConstructor('NonExistent');
    expect(ctor).toBeUndefined();
  });

  // info 清空实例应清除所有缓存
  it('should clear all instances', async () => {
    container.register(TestServiceA);
    await container.createInstance('TestServiceA');
    container.clearInstances();

    expect(container.getInstance('TestServiceA')).toBeUndefined();
  });

  // info 清空实例后注册表应保留
  it('should keep registry after clearing instances', () => {
    container.register(TestServiceA);
    container.clearInstances();

    expect(container.has('TestServiceA')).toBe(true);
    expect(container.getAllNames()).toContain('TestServiceA');
  });
});