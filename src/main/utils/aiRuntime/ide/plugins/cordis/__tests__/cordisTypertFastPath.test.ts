/**
 * @jest-environment node
 */
import { Remote } from '@deepseek-ai/dsh-typert-protocol';
import {
  invalidateDshTypertFastPath,
  readDshTypertDiagnostics,
  resolveDshRemoteMethod,
} from '../cordisTypertFastPath';

function markRemoteAlias(target: object, implementation: string, exportName: string): void {
  let initializer: (() => void) | undefined;
  const decorator = Remote(exportName) as unknown as (
    method: unknown,
    context: {
      private: boolean;
      static: boolean;
      name: string;
      addInitializer(callback: () => void): void;
    },
  ) => void;
  decorator(Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), implementation)?.value, {
    private: false,
    static: false,
    name: implementation,
    addInitializer(callback) {
      initializer = callback;
    },
  });
  initializer?.call(target);
}

describe('cordisTypertFastPath', () => {
  it('从官方 Remote 标记解析导出名到实现成员，并直读挂载注册表诊断', () => {
    class DemoService {
      value = 42;
      ping() {
        return this.value;
      }
    }
    const service = new DemoService();
    markRemoteAlias(service, 'ping', 'wirePing');
    const packages = [{
      model: {
        services: [{
          key: 'demo',
          members: [{ name: 'wirePing' }],
        }],
      },
    }];
    const registry = {
      listPackages: jest.fn(() => packages),
      list: jest.fn(() => [{}, {}]),
    };
    const ctx = {
      typert: registry,
      get: (name: string) => name === 'demo' ? service : undefined,
    };

    expect(readDshTypertDiagnostics(ctx)).toEqual({
      available: true,
      hostPackages: 1,
      schemas: 2,
      namespaces: 1,
    });

    const resolved = resolveDshRemoteMethod(ctx, service, 'demo', 'wirePing');
    expect(resolved).toMatchObject({
      implementation: 'ping',
      exportName: 'wirePing',
      reflected: true,
      stream: false,
    });
    expect(resolved?.fn()).toBe(42);
    expect(resolveDshRemoteMethod(ctx, service, 'demo', 'missing')).toBeUndefined();
  });

  it('注册表版本变化后重建 namespace 索引', () => {
    let packages = [{ model: { services: [{ key: 'demo', members: [{ name: 'ping' }] }] } }];
    const ctx = {
      typert: {
        listPackages: () => packages,
        list: () => [],
      },
    };
    expect(readDshTypertDiagnostics(ctx).namespaces).toBe(1);
    packages = [];
    invalidateDshTypertFastPath();
    expect(readDshTypertDiagnostics(ctx).namespaces).toBe(0);
  });

  it('优先按 Typert 本地描述符解析异构命名空间的服务与取消信号语义', () => {
    const service = {
      marker: 'session-controller',
      control(signal: unknown) {
        return { self: this, signal };
      },
      rename() {
        return 'renamed';
      },
    };
    const descriptors = new Map<string, unknown>([
      [
        'session/control',
        {
          service: 'sessionController',
          method: 'control',
          mode: 'stream',
          cancellation: { parameter: 'signal' },
        },
      ],
      ['session/rename', { service: 'sessionController', method: 'rename' }],
    ]);
    const ctx = {
      get: (name: string) => {
        if (name === 'sessionController') return service;
        if (name === 'typert') {
          return { local: { get: (endpoint: string) => descriptors.get(endpoint) } };
        }
        return undefined;
      },
    };

    const resolved = resolveDshRemoteMethod(ctx, undefined, 'session', 'control');
    expect(resolved).toMatchObject({
      implementation: 'control',
      serviceKey: 'sessionController',
      stream: true,
      reflected: true,
      cancellation: true,
    });
    expect(resolved?.service).toBe(service);
    const streamResult = resolved?.fn('signal') as { self: unknown; signal: unknown };
    expect(streamResult.self).toBe(service);
    expect(streamResult.signal).toBe('signal');

    const rename = resolveDshRemoteMethod(ctx, undefined, 'session', 'rename');
    expect(rename).toMatchObject({
      serviceKey: 'sessionController',
      stream: false,
      cancellation: false,
    });

    // info 描述符声明的所属服务未挂载时返回未解析（不得误落到同名的其它服务）
    const missing = resolveDshRemoteMethod(
      { get: (name: string) => (name === 'typert' ? { local: { get: () => descriptors.get('session/control') } } : undefined) },
      undefined,
      'session',
      'control',
    );
    expect(missing).toBeUndefined();
  });
});
