/**
 * @jest-environment node
 */
/**
 * 官方子进程服务宿主桥测试：spawn 包装、Electron node 模式环境变量作用域、
 * 嵌套与异常恢复、幂等与监听安装。
 */
import {
  installOfficialSubprocessCompat,
  resetOfficialSubprocessCompatForTest,
  wrapOfficialSubprocessService,
} from '../cordisSubprocessHostBridge';

/** 模拟 Electron 主进程版本标记并返回恢复函数 */
function stubElectronVersion(): () => void {
  const versions = process.versions as Record<string, string | undefined>;
  const original = versions.electron;
  versions.electron = '30.0.0';
  return () => {
    if (original === undefined) {
      delete versions.electron;
    } else {
      versions.electron = original;
    }
  };
}

beforeEach(() => {
  resetOfficialSubprocessCompatForTest();
  delete (process.env as Record<string, string | undefined>).ELECTRON_RUN_AS_NODE;
});

afterEach(() => {
  delete (process.env as Record<string, string | undefined>).ELECTRON_RUN_AS_NODE;
});

describe('wrapOfficialSubprocessService', () => {
  it('Electron 主进程内同步 spawn 期间设置环境变量并在返回后恢复', () => {
    const restore = stubElectronVersion();
    const observed: Array<string | undefined> = [];
    const rawService = {
      spawn: jest.fn(function (this: unknown, spec: { argv: string[] }) {
        observed.push(process.env.ELECTRON_RUN_AS_NODE);
        expect(this).toBe(rawService);
        return { spec };
      }),
    };
    try {
      expect(wrapOfficialSubprocessService(rawService)).toBe(true);
      const result = rawService.spawn({ argv: ['node', 'x.js'] }) as unknown;
      expect(result).toEqual({ spec: { argv: ['node', 'x.js'] } });
      expect(observed).toEqual(['1']);
      expect(process.env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    } finally {
      restore();
    }
  });

  it('嵌套 spawn 与外层抛错时正确恢复原值', () => {
    const restore = stubElectronVersion();
    process.env.ELECTRON_RUN_AS_NODE = 'keep';
    const observed: Array<string | undefined> = [];
    const service = {
      spawn: jest.fn((spec: { nested?: boolean; fail?: boolean }) => {
        observed.push(process.env.ELECTRON_RUN_AS_NODE);
        if (spec.fail) {
          throw new Error('spawn failed');
        }
        if (spec.nested) {
          service.spawn({});
        }
        return spec;
      }),
    };
    try {
      expect(wrapOfficialSubprocessService(service)).toBe(true);
      service.spawn({ nested: true });
      expect(observed).toEqual(['1', '1']);
      expect(process.env.ELECTRON_RUN_AS_NODE).toBe('keep');
      expect(() => service.spawn({ fail: true })).toThrow('spawn failed');
      expect(process.env.ELECTRON_RUN_AS_NODE).toBe('keep');
    } finally {
      restore();
    }
  });

  it('非 Electron 环境不改动环境变量', () => {
    const versions = process.versions as Record<string, string | undefined>;
    const original = versions.electron;
    delete versions.electron;
    const observed: Array<string | undefined> = [];
    const service = {
      spawn: () => {
        observed.push(process.env.ELECTRON_RUN_AS_NODE);
        return 'ok';
      },
    };
    try {
      expect(wrapOfficialSubprocessService(service)).toBe(true);
      expect(service.spawn()).toBe('ok');
      expect(observed).toEqual([undefined]);
    } finally {
      if (original !== undefined) {
        versions.electron = original;
      }
    }
  });

  it('幂等包装且拒绝非法服务形状', () => {
    const raw = { spawn: jest.fn() };
    expect(wrapOfficialSubprocessService(raw)).toBe(true);
    const wrapped = raw.spawn;
    expect(wrapOfficialSubprocessService(raw)).toBe(false);
    expect(raw.spawn).toBe(wrapped);
    expect(wrapOfficialSubprocessService(undefined)).toBe(false);
    expect(wrapOfficialSubprocessService({})).toBe(false);
    expect(wrapOfficialSubprocessService({ spawn: 'not-function' })).toBe(false);
  });

  it('installOfficialSubprocessCompat 仅包装 subprocess 服务并返回取消监听函数', () => {
    let listener: ((name: unknown, value: unknown) => void) | undefined;
    const off = jest.fn();
    const ctx = {
      on: jest.fn((_event: string, fn: (name: unknown, value: unknown) => void) => {
        listener = fn;
        return off;
      }),
    };
    const dispose = installOfficialSubprocessCompat(ctx);
    expect(ctx.on).toHaveBeenCalledWith('internal/service', expect.any(Function), { global: true });

    const toolsService = { spawn: jest.fn() };
    listener?.('tools', toolsService);
    expect(wrapOfficialSubprocessService(toolsService)).toBe(true);

    const subprocessService = { spawn: jest.fn(() => 'spawned') };
    listener?.('subprocess', subprocessService);
    expect(subprocessService.spawn()).toBe('spawned');

    dispose();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('缺少事件接口时安装返回空取消函数', () => {
    const dispose = installOfficialSubprocessCompat({});
    expect(typeof dispose).toBe('function');
    expect(() => dispose()).not.toThrow();
  });
});
