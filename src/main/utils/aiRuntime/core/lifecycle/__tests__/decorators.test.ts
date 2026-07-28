// info 装饰器单元测试

import { Phase } from '../constants';
import {
  Injectable,
  ServicePhase,
  DependsOn,
  registerService,
  getServiceMetadata,
} from '../decorators';
import { BaseService } from '../BaseService';

describe('Decorators', () => {
  // info 使用 @Injectable 装饰器应设置服务名称
  it('should set service name with @Injectable', () => {
    @Injectable('MyService')
    class TestService extends BaseService {}

    const meta = getServiceMetadata(TestService);
    expect(meta).toBeDefined();
    expect(meta!.name).toBe('MyService');
  });

  // info 使用 @ServicePhase 装饰器应设置服务阶段
  it('should set service phase with @ServicePhase', () => {
    @Injectable('MyService')
    @ServicePhase(Phase.BeforeReady)
    class TestService extends BaseService {}

    const meta = getServiceMetadata(TestService);
    expect(meta).toBeDefined();
    expect(meta!.phase).toBe(Phase.BeforeReady);
  });

  // info 使用 @DependsOn 装饰器应设置依赖列表
  it('should set dependencies with @DependsOn', () => {
    @Injectable('MyService')
    @DependsOn(['OtherService', 'AnotherService'])
    class TestService extends BaseService {}

    const meta = getServiceMetadata(TestService);
    expect(meta).toBeDefined();
    expect(meta!.dependsOn).toEqual(['OtherService', 'AnotherService']);
  });

  // info 组合使用多个装饰器
  it('should combine multiple decorators', () => {
    @Injectable('CombinedService')
    @ServicePhase(Phase.Background)
    @DependsOn(['DbService'])
    class TestService extends BaseService {}

    const meta = getServiceMetadata(TestService);
    expect(meta).toBeDefined();
    expect(meta!.name).toBe('CombinedService');
    expect(meta!.phase).toBe(Phase.Background);
    expect(meta!.dependsOn).toEqual(['DbService']);
  });

  // info 未设置装饰器的服务应返回默认元数据
  it('should return default metadata for undecorated service', () => {
    class PlainService extends BaseService {}

    const meta = getServiceMetadata(PlainService);
    expect(meta).toBeUndefined();
  });

  // info 使用 registerService 函数注册元数据
  it('should register metadata with registerService', () => {
    class TestService extends BaseService {}
    registerService(TestService, {
      name: 'RegisteredService',
      phase: Phase.Background,
      dependsOn: ['DepA'],
    });

    const meta = getServiceMetadata(TestService);
    expect(meta).toBeDefined();
    expect(meta!.name).toBe('RegisteredService');
    expect(meta!.phase).toBe(Phase.Background);
    expect(meta!.dependsOn).toEqual(['DepA']);
  });

  // info registerService 应覆盖默认值
  it('should override defaults with registerService', () => {
    class TestService extends BaseService {}
    registerService(TestService, { name: 'CustomService' });

    const meta = getServiceMetadata(TestService);
    expect(meta).toBeDefined();
    expect(meta!.name).toBe('CustomService');
    // 其他字段应使用默认值
    expect(meta!.phase).toBe(Phase.WhenReady);
    expect(meta!.priority).toBe(100);
    expect(meta!.errorHandling).toBe('graceful');
  });

  // info registerService 应合并已有的装饰器元数据
  it('should merge with existing decorator metadata', () => {
    @Injectable('DecoratedService')
    @ServicePhase(Phase.BeforeReady)
    class TestService extends BaseService {}

    // registerService 覆盖部分字段
    registerService(TestService, { dependsOn: ['ExtraDep'] });

    const meta = getServiceMetadata(TestService);
    expect(meta).toBeDefined();
    expect(meta!.name).toBe('DecoratedService'); // 保留装饰器设置
    expect(meta!.phase).toBe(Phase.BeforeReady); // 保留装饰器设置
    expect(meta!.dependsOn).toEqual(['ExtraDep']); // 被 registerService 覆盖
  });

  // info 装饰器和 registerService 都不使用时元数据应保持 undefined
  it('should keep metadata undefined without any registration', () => {
    class PlainService extends BaseService {}
    expect(getServiceMetadata(PlainService)).toBeUndefined();
  });
});