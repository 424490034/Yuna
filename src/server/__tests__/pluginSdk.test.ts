/**
 * @jest-environment node
 */
import {
  defineManifest,
  definePlugin,
  getYuna,
  type PluginHookHandler,
  type YunaApi,
} from '../../../tools/download-plugin-sdk/src';

describe('下载插件 SDK', () => {
  afterEach(() => {
    delete (globalThis as { yuna?: YunaApi }).yuna;
  });

  it('注册钩子与命令', () => {
    const hooks: Array<{ name: string; handler: PluginHookHandler }> = [];
    const commands: Array<{ id: string; handler: unknown }> = [];
    const yuna = {
      version: '1',
      config: {},
      log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
      storage: {
        get: jest.fn(),
        set: jest.fn(),
        delete: jest.fn(),
        getAll: jest.fn(() => ({})),
      },
      hooks: { register: jest.fn() },
      commands: {
        register: (id: string, handler: unknown) => {
          commands.push({ id, handler });
        },
      },
      registerHook: (name: string, handler: PluginHookHandler) => {
        hooks.push({ name, handler });
      },
      on: jest.fn(),
    } as unknown as YunaApi;
    (globalThis as { yuna?: YunaApi }).yuna = yuna;
    const handler = () => ({ outs: 'demo.bin' });
    definePlugin({
      hooks: { beforeCreate: handler },
      commands: { echo: () => ({ ok: true }) },
    });
    expect(hooks).toEqual([{ name: 'beforeCreate', handler }]);
    expect(commands).toHaveLength(1);
    expect(commands[0]?.id).toBe('echo');
  });

  it('宿主缺失时抛出可读错误', () => {
    expect(() => getYuna()).toThrow('宿主 API 不可用');
  });

  it('清单补默认值', () => {
    const manifest = defineManifest({
      id: 'demo.plugin',
      name: 'Demo',
      version: '0.1.0',
      hooks: ['beforeCreate'],
      permissions: ['log'],
    });
    expect(manifest.apiVersion).toBe(2);
    expect(manifest.builtin).toBe(false);
    expect(manifest.enabled).toBe(true);
  });
});
