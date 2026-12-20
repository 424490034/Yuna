/**
 * @jest-environment node
 */
/**
 * 宿主工具兼容桥测试：官方服务包装、旧式定义归一、官方定义直通、投影回收与冲突回滚。
 */
import {
  installOfficialToolsCompat,
  isOfficialRegisteredToolName,
  resetOfficialToolsCompatForTest,
  wrapOfficialToolsService,
} from '../cordisToolsHostBridge';
import { disposeCordisContributions, listCordisContributions } from '../../cordisContributionRegistry';
import { executeCordisTool, findCordisTool, resetCordisTools } from '../cordisToolsAdapter';
import { runInPluginScope } from '../cordisServiceHost';

/** 构造官方 ToolsService 替身 */
function makeOfficialService(onRegister?: (definition: unknown) => (() => void) | undefined): {
  service: Record<string, unknown>;
  registerCalls: Array<{ definition: Record<string, unknown>; thisArg: unknown }>;
} {
  const registerCalls: Array<{ definition: Record<string, unknown>; thisArg: unknown }> = [];
  const service: Record<string, unknown> = {
    layers: {},
    setRoot: jest.fn(),
    include: jest.fn(),
    register: jest.fn(function (this: unknown, definition: unknown) {
      registerCalls.push({ definition: definition as Record<string, unknown>, thisArg: this });
      return onRegister ? onRegister(definition) : jest.fn();
    }),
  };
  return { service, registerCalls };
}

/** 构造调用方上下文 */
function makeCallerCtx(options: {
  pluginId?: string;
  fiberName?: string;
  withEffect?: boolean;
}): {
  ctx: Record<string, unknown>;
  effectDisposers: Array<() => void>;
} {
  const effectDisposers: Array<() => void> = [];
  const ctx: Record<string, unknown> = {
    fiber: {
      name: options.fiberName,
      entry: options.pluginId ? { id: options.pluginId, options: { id: options.pluginId } } : {},
    },
  };
  if (options.withEffect !== false) {
    ctx.effect = jest.fn((callback: () => unknown) => {
      const returned = callback();
      const dispose = typeof returned === 'function' ? (returned as () => void) : () => undefined;
      effectDisposers.push(dispose);
      return dispose;
    });
  }
  return { ctx, effectDisposers };
}

afterEach(() => {
  resetOfficialToolsCompatForTest();
  resetCordisTools();
  disposeCordisContributions();
});

describe('wrapOfficialToolsService', () => {
  it('非官方服务形状返回 false', () => {
    expect(wrapOfficialToolsService(undefined)).toBe(false);
    expect(wrapOfficialToolsService({ register: jest.fn() })).toBe(false);
    expect(wrapOfficialToolsService({ register: jest.fn(), setRoot: jest.fn(), include: jest.fn() })).toBe(false);
  });

  it('同一服务重复包装返回 false', () => {
    const { service } = makeOfficialService();
    expect(wrapOfficialToolsService(service)).toBe(true);
    expect(wrapOfficialToolsService(service)).toBe(false);
  });

  it('tools.include(registry) 后向 registry 注册的工具同步投影并随清理回收', () => {
    const { service } = makeOfficialService();
    const included: unknown[] = [];
    service.include = jest.fn((registry: unknown) => {
      included.push(registry);
      return jest.fn();
    });
    wrapOfficialToolsService(service);
    const disposeOfficial = jest.fn();
    const registry = { register: jest.fn(() => disposeOfficial) };

    let cleanup: (() => void) | undefined;
    runInPluginScope('registry-plugin', () => {
      (service.include as unknown as (this: unknown, value: unknown) => () => void).call(service, registry);
      cleanup = (registry.register as unknown as (value: unknown) => () => void)({
        name: 'registry_tool',
        description: 'registry tool',
        parameters: { type: 'object', properties: {} },
        execute: async () => ({ ok: true }),
      });
      expect(isOfficialRegisteredToolName('registry_tool')).toBe(true);
      expect(findCordisTool({ pluginId: 'registry-plugin', name: 'registry_tool' })).toBeDefined();
    });

    expect(included).toEqual([registry]);
    cleanup?.();
    expect(disposeOfficial).toHaveBeenCalledTimes(1);
    expect(isOfficialRegisteredToolName('registry_tool')).toBe(false);
    expect(findCordisTool({ pluginId: 'registry-plugin', name: 'registry_tool' })).toBeUndefined();
  });

  it('旧式定义归一为官方完整定义并投影进宿主执行表', async () => {
    const { service, registerCalls } = makeOfficialService();
    wrapOfficialToolsService(service);
    const { ctx } = makeCallerCtx({ pluginId: 'demo' });
    const legacyExecute = jest.fn(async (args: unknown) => ({ echo: args }));
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;

    const cleanup = wrapped.call({ ctx }, {
      name: 'echo_tool',
      description: '回声工具',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: ['string', 'null'], enum: ['a'] },
          count: { type: 'number' },
        },
        required: ['mode', 'missing'],
      },
      timeoutMs: 5000,
      execute: legacyExecute,
    });

    expect(registerCalls).toHaveLength(1);
    const prepared = registerCalls[0].definition;
    expect(prepared.name).toBe('echo_tool');
    expect(prepared.timeoutMs).toBe(5000);
    expect((prepared.output as { render: (args: unknown, value: unknown) => unknown }).render({}, 'plain')).toEqual([
      { type: 'text', text: 'plain' },
    ]);
    expect((prepared.output as { render: (args: unknown, value: unknown) => unknown }).render({}, { a: 1 })).toEqual([
      { type: 'text', text: '{"a":1}' },
    ]);
    expect((prepared.output as { render: (args: unknown, value: unknown) => unknown }).render({}, undefined)).toEqual([]);
    const parameters = prepared.parameters as {
      type: string;
      properties: Record<string, unknown>;
      required?: string[];
    };
    expect(parameters.type).toBe('object');
    expect(parameters.required).toEqual(['mode']);
    expect(parameters.properties.mode).toMatchObject({ oneOf: [{ type: 'string', enum: ['a'] }, { type: 'null' }] });

    expect(isOfficialRegisteredToolName('echo_tool')).toBe(true);
    expect(listCordisContributions().tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ pluginId: 'demo', name: 'echo_tool', description: '回声工具' }),
      ]),
    );
    const projected = findCordisTool({ pluginId: 'demo', name: 'echo_tool' });
    expect(projected).toBeDefined();
    await expect(
      executeCordisTool({ pluginId: 'demo', name: 'echo_tool', args: { mode: 'a' } }),
    ).resolves.toEqual({ echo: { mode: 'a' } });
    expect(legacyExecute).toHaveBeenCalledWith({ mode: 'a' }, expect.anything());

    cleanup();
    expect(isOfficialRegisteredToolName('echo_tool')).toBe(false);
    expect(findCordisTool({ pluginId: 'demo', name: 'echo_tool' })).toBeUndefined();
  });

  it('官方完整定义原样直通官方注册并保留原对象为宿主定义', async () => {
    const { service, registerCalls } = makeOfficialService();
    wrapOfficialToolsService(service);
    const { ctx } = makeCallerCtx({ pluginId: 'official-plugin' });
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;
    const render = jest.fn();
    const execute = jest.fn(async () => 'ran');
    const definition = {
      name: 'cua_run_code',
      description: '运行 CUA 程序',
      parameters: { type: 'object', properties: { code: { type: 'string' } } },
      output: { schema: {}, render },
      execute,
    };

    const cleanup = wrapped.call({ ctx }, definition);
    expect(registerCalls[0].definition).toBe(definition);
    expect(findCordisTool({ pluginId: 'official-plugin', name: 'cua_run_code' })).toBe(definition);
    expect(isOfficialRegisteredToolName('cua_run_code')).toBe(true);
    await expect(
      executeCordisTool({ pluginId: 'official-plugin', name: 'cua_run_code', args: { code: 'x' } }),
    ).resolves.toBe('ran');

    cleanup();
    cleanup();
    expect(isOfficialRegisteredToolName('cua_run_code')).toBe(false);
    expect(findCordisTool({ pluginId: 'official-plugin', name: 'cua_run_code' })).toBeUndefined();
  });

  it('归属插件 id 依次取作用域、Loader 条目选项、条目 id、fiber 名与 unknown', () => {
    const { service } = makeOfficialService();
    wrapOfficialToolsService(service);
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;
    const def = {
      name: 'owner_tool',
      description: '',
      execute: () => ({}),
    };

    const scoped = makeCallerCtx({ pluginId: 'fiber-id' });
    runInPluginScope('scope-id', () => wrapped.call({ ctx: scoped.ctx }, { ...def, name: 'owner_scope' }));
    expect(findCordisTool({ pluginId: 'scope-id', name: 'owner_scope' })).toBeDefined();

    const optionId = makeCallerCtx({ pluginId: 'option-id' });
    wrapped.call({ ctx: optionId.ctx }, { ...def, name: 'owner_option' });
    expect(findCordisTool({ pluginId: 'option-id', name: 'owner_option' })).toBeDefined();

    const entryOnly = { fiber: { entry: { id: 'entry-id' } }, effect: jest.fn() };
    wrapped.call({ ctx: entryOnly }, { ...def, name: 'owner_entry' });
    expect(findCordisTool({ pluginId: 'entry-id', name: 'owner_entry' })).toBeDefined();

    const fiberName = { fiber: { name: 'fiber-name' }, effect: jest.fn() };
    wrapped.call({ ctx: fiberName }, { ...def, name: 'owner_fiber' });
    expect(findCordisTool({ pluginId: 'fiber-name', name: 'owner_fiber' })).toBeDefined();

    wrapped.call({ ctx: { effect: jest.fn() } }, { ...def, name: 'owner_unknown' });
    expect(findCordisTool({ pluginId: '(unknown)', name: 'owner_unknown' })).toBeDefined();
  });

  it('无 this.ctx 时回落到服务自身 ctx', () => {
    const { service } = makeOfficialService();
    const serviceCtx = makeCallerCtx({ pluginId: 'service-owner' }).ctx;
    service.ctx = serviceCtx;
    wrapOfficialToolsService(service);
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;
    wrapped.call(undefined, { name: 'svc_owner_tool', description: '', execute: () => ({}) });
    expect(findCordisTool({ pluginId: 'service-owner', name: 'svc_owner_tool' })).toBeDefined();
  });

  it('传入旧式 options 时透传官方注册', () => {
    const { service, registerCalls } = makeOfficialService();
    wrapOfficialToolsService(service);
    const { ctx } = makeCallerCtx({ pluginId: 'opt-plugin' });
    const wrapped = service.register as (this: unknown, definition: unknown, options?: unknown) => () => void;
    const options = { when: () => true };
    wrapped.call({ ctx }, { name: 'opt_tool', description: '', execute: () => ({}) }, options);
    expect(registerCalls[0].definition.name).toBe('opt_tool');
    expect(findCordisTool({ pluginId: 'opt-plugin', name: 'opt_tool' })).toBeDefined();
  });

  it('非法旧式定义在调用官方注册前抛错', () => {
    const { service, registerCalls } = makeOfficialService();
    wrapOfficialToolsService(service);
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;
    expect(() => wrapped.call({}, { name: 'bad name', execute: () => ({}) })).toThrow(/invalid cordis tool name/);
    expect(() => wrapped.call({}, { name: 'run_code', execute: () => ({}) })).toThrow(/reserved/);
    expect(() => wrapped.call({}, { name: 'no_exec' })).toThrow(/must declare execute/);
    expect(() => wrapped.call({}, { name: '', execute: () => ({}) })).toThrow(/non-empty name/);
    expect(registerCalls).toHaveLength(0);
  });

  it('官方注册抛错时向上传递且不产生投影与计数', () => {
    const { service } = makeOfficialService(() => {
      throw new Error('官方冲突');
    });
    wrapOfficialToolsService(service);
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;
    const { ctx } = makeCallerCtx({ pluginId: 'conflict' });
    expect(() => wrapped.call({ ctx }, { name: 'dup_official', description: '', execute: () => ({}) })).toThrow(
      '官方冲突',
    );
    expect(isOfficialRegisteredToolName('dup_official')).toBe(false);
    expect(findCordisTool({ pluginId: 'conflict', name: 'dup_official' })).toBeUndefined();
  });

  it('跨作用域同名注册共享目录投影（官方 per-agent 变体语义）', () => {
    const disposers: Array<() => void> = [];
    const { service } = makeOfficialService(() => {
      const dispose = jest.fn();
      disposers.push(dispose);
      return dispose;
    });
    wrapOfficialToolsService(service);
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;
    const ctxA = makeCallerCtx({ pluginId: 'plugin-a' }).ctx;
    const ctxB = makeCallerCtx({ pluginId: 'plugin-b' }).ctx;
    const cleanupA = wrapped.call({ ctx: ctxA }, { name: 'shared_name', description: '', execute: () => ({}) });
    expect(isOfficialRegisteredToolName('shared_name')).toBe(true);
    expect(findCordisTool({ pluginId: 'plugin-a', name: 'shared_name' })).toBeDefined();

    // info 跨作用域合法变体不抛错：目录投影共享（首定义占据目录槽位）
    const cleanupB = wrapped.call({ ctx: ctxB }, { name: 'shared_name', description: '', execute: () => ({}) });
    expect(disposers).toHaveLength(2);
    expect(isOfficialRegisteredToolName('shared_name')).toBe(true);

    // info 首个注册者注销后共享投影仍由剩余变体持有（官方计数递减为 1）
    cleanupA();
    expect(isOfficialRegisteredToolName('shared_name')).toBe(true);
    expect(findCordisTool({ pluginId: 'plugin-a', name: 'shared_name' })).toBeDefined();

    // info 官方 disposer 直接调用不递减宿主计数（由宿主 cleanup 统一管理）
    disposers[0]();
    expect(isOfficialRegisteredToolName('shared_name')).toBe(true);

    // info 末位注销：共享投影与官方计数一并回收
    cleanupB();
    expect(isOfficialRegisteredToolName('shared_name')).toBe(false);
    expect(findCordisTool({ pluginId: 'plugin-a', name: 'shared_name' })).toBeUndefined();
  });

  it('绑定 callerCtx.effect，在 fiber 销毁时自动回收投影与计数', () => {
    const disposers: Array<() => void> = [];
    const { service } = makeOfficialService(() => {
      const dispose = jest.fn();
      disposers.push(dispose);
      return dispose;
    });
    wrapOfficialToolsService(service);
    const { ctx, effectDisposers } = makeCallerCtx({ pluginId: 'effect-plugin' });
    const wrapped = service.register as (this: unknown, definition: unknown) => () => void;
    wrapped.call({ ctx }, { name: 'effect_tool', description: '', execute: () => ({}) });
    expect(effectDisposers).toHaveLength(1);
    expect(isOfficialRegisteredToolName('effect_tool')).toBe(true);
    effectDisposers[0]();
    expect(isOfficialRegisteredToolName('effect_tool')).toBe(false);
    expect(findCordisTool({ pluginId: 'effect-plugin', name: 'effect_tool' })).toBeUndefined();
    expect(disposers[0]).toHaveBeenCalledTimes(1);
  });
});

describe('installOfficialToolsCompat', () => {
  it('通过 internal/service 全局监听包装后续提供的 tools 服务', () => {
    let listener: ((name: unknown, value: unknown) => void) | undefined;
    const off = jest.fn();
    const ctx = {
      on: jest.fn((_event: string, fn: (name: unknown, value: unknown) => void, options?: unknown) => {
        listener = fn;
        expect(options).toEqual({ global: true });
        return off;
      }),
    };
    const uninstall = installOfficialToolsCompat(ctx);
    expect(listener).toBeDefined();

    const { service } = makeOfficialService();
    const originalRegister = service.register as unknown;
    listener?.('other', service);
    expect(service.register).toBe(originalRegister);
    expect(typeof service.register).toBe('function');

    const { service: toolsService } = makeOfficialService();
    const originalToolsRegister = toolsService.register as unknown;
    listener?.('tools', toolsService);
    expect(typeof toolsService.register).toBe('function');
    expect(toolsService.register).not.toBe(originalToolsRegister);

    uninstall();
    expect(off).toHaveBeenCalledTimes(1);
  });

  it('非上下文对象返回空取消函数', () => {
    expect(typeof installOfficialToolsCompat(undefined)).toBe('function');
    expect(typeof installOfficialToolsCompat({})).toBe('function');
  });
});
