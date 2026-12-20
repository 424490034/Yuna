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
});
