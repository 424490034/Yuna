import type { DownloadPluginCapabilityName } from '../../types';
import { createQuickJsPluginSandbox } from '../sandbox';
import type { SandboxHostCall } from '../sandboxTypes';

/** 创建沙箱 */
const sandbox = createQuickJsPluginSandbox();

/** 默认宿主调用 */
const createHost = (
  overrides: Partial<Record<string, SandboxHostCall>> = {},
): SandboxHostCall => {
  const calls: Record<string, SandboxHostCall> = {
    config: async () => '{}',
    ...overrides,
  };
  return async (operation, payload) => {
    const handler = calls[operation];
    if (!handler) {
      return 'null';
    }
    return handler(operation, payload);
  };
};

/** 执行脚本钩子 */
const run = (
  scriptSource: string,
  options: {
    permissions?: DownloadPluginCapabilityName[];
    timeoutMs?: number;
    memoryLimitBytes?: number;
    host?: SandboxHostCall;
    hook?: 'beforeCreate' | 'beforeFinalize' | 'afterComplete' | 'onError';
    context?: unknown;
  } = {},
) =>
  sandbox.runHook(
    {
      pluginId: 'example.sandbox',
      hook: options.hook ?? 'beforeCreate',
      context: options.context ?? { uris: ['https://example.com/a.bin'] },
      config: {},
      permissions: options.permissions ?? [],
      scriptSource,
      scopeId: 'test',
      timeoutMs: options.timeoutMs,
      memoryLimitBytes: options.memoryLimitBytes,
    },
    options.host ?? createHost(),
  );

describe('quickjs plugin sandbox', () => {
  it('执行注册的钩子并返回结果', async () => {
    const result = await run(`
      yuna.registerHook('beforeCreate', function (context) {
        return { uris: [context.uris[0], 'https://mirror.example.com/a.bin'] };
      });
    `);
    expect(result).toEqual({
      uris: [
        'https://example.com/a.bin',
        'https://mirror.example.com/a.bin',
      ],
    });
  }, 60_000);

  it('禁用 eval、Function、Proxy 且不暴露 Node 能力', async () => {
    const result = await run(`
      yuna.registerHook('beforeCreate', function () {
        return {
          flags: [
            typeof eval,
            typeof Function,
            typeof Proxy,
            typeof require,
            typeof process,
            typeof fetch,
            typeof fs,
            typeof (function () {}).constructor
          ].join(',')
        };
      });
    `);
    expect(result).toEqual({
      flags:
        'undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined',
    });
  }, 60_000);

  it('超时后中断执行', async () => {
    await expect(
      run(
        `yuna.registerHook('beforeCreate', function () { while (true) {} });`,
        { timeoutMs: 100 },
      ),
    ).rejects.toThrow('超时');
  }, 60_000);

  it('内存超限后终止分配', async () => {
    await expect(
      run(
        `
        yuna.registerHook('beforeCreate', function () {
          var items = [];
          for (var index = 0; index < 100000; index += 1) {
            items.push(new Array(1000).fill('x'));
          }
          return { ok: true };
        });
        `,
        { memoryLimitBytes: 8 * 1024 * 1024 },
      ),
    ).rejects.toThrow();
  }, 60_000);

  it('宿主拒绝调用时错误回传插件', async () => {
    const host = createHost({
      'storage.get': async () => {
        throw new Error('插件未声明该能力：storage');
      },
    });
    await expect(
      run(
        `yuna.registerHook('beforeCreate', function () { return { value: yuna.storage.get('x') }; });`,
        { host, permissions: ['storage'] },
      ),
    ).rejects.toThrow('未声明该能力');
  }, 60_000);

  it('执行插件命令', async () => {
    const result = await sandbox.runCommand(
      {
        pluginId: 'example.sandbox',
        commandId: 'refresh',
        payload: { force: true },
        config: {},
        permissions: [],
        scriptSource: `
          yuna.commands.register('refresh', function (payload) {
            return { forced: payload.force, value: 1 };
          });
        `,
        scopeId: 'test-command',
      },
      createHost(),
    );
    expect(result).toEqual({ forced: true, value: 1 });
  }, 60_000);

  it('通过预置对象调用文件与密钥存储', async () => {
    const calls: Array<{ operation: string; payload: string }> = [];
    const host = createHost({
      'fsStorage.write': async (operation, payload) => {
        calls.push({ operation, payload });
        return 'null';
      },
      'secret.get': async () => '"secret-value"',
    });
    const result = await run(
      `
      yuna.registerHook('beforeCreate', function () {
        yuna.fsStorage.write('cache/a.txt', 'data', { overwrite: false });
        return { value: yuna.secret.get('token'), usage: yuna.fsStorage.usage() };
      });
      `,
      {
        host,
        permissions: ['fs.storage.write', 'secret.read'],
      },
    );
    expect(result).toEqual({ value: 'secret-value', usage: null });
    expect(calls[0].operation).toBe('fsStorage.write');
    expect(JSON.parse(calls[0].payload)).toEqual({
      path: 'cache/a.txt',
      data: 'data',
      overwrite: false,
    });
  }, 60_000);

  it('执行完成前钩子', async () => {
    const result = await run(
      `yuna.registerHook('beforeFinalize', function (context) { return { filePath: context.task.gid + '.done' }; });`,
      {
        hook: 'beforeFinalize',
        context: {
          task: { gid: 'g1' },
          filePath: 'C:/downloads/a.bin',
        },
      },
    );
    expect(result).toEqual({ filePath: 'g1.done' });
  }, 60_000);
});
