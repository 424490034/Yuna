/**
 * @jest-environment node
 */
// info 官方能力服务挂载层单测：服务名暴露、插件提示词段读取语义。
// info jest 沙箱无法加载纯 ESM 官方包，桩导入器与官方构造函数同形状。
import fs from 'node:fs';
// info jest.mock 工厂只能引用 mock 前缀的外部绑定：路径/临时目录用别名带入
import mockOs from 'node:os';
import mockPath from 'node:path';
import Schema from '@deepseek-ai/schemastery';
// info 落盘目录按 tmpdir 隔离：settings.register 会写 userData 下的 plugin-settings
jest.mock('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'userData'
        ? mockPath.join(mockOs.tmpdir(), `yuna-cordis-settings-${process.pid}`)
        : mockOs.tmpdir(),
  },
}));
import {
  ensureSettingsRegisterCompat,
  listSessionProjectionKeys,
  mountDshHostServices,
  readPluginPromptSections,
  resetDshHostServices,
} from '../cordisHostServiceMount';
import type { Context } from '@deepseek-ai/cordis';
import type { DshHostServiceImporter, DshHostServiceModules } from '../../cordisRuntime.types';

/** 构造一个只提供 provide/emit 的最小 Context 桩 */
function makeContextStub(): {
  ctx: Context;
  provided: Map<string, unknown>;
} {
  const provided = new Map<string, unknown>();
  const ctx = {
    provide: (name: string, value: unknown) => {
      provided.set(name, value);
    },
  } as unknown as Context;
  return { ctx, provided };
}

/** 造一个带 section/assemble 的系统提示词服务桩 */
function makeSystemPromptStub() {
  return class SystemPromptStub {
    /** 已注册段 */
    private readonly sections: Array<{ name: string; text: string }> = [];

    /**
     * 构造即注册服务
     *
     * @param ctx 宿主 Context
     * @param _config 服务配置
     */
    constructor(ctx: Context, _config: Record<string, unknown>) {
      (ctx as unknown as { provide: (n: string, v: unknown) => void }).provide('systemPrompt', this);
    }

    /**
     * 注册一段提示词
     *
     * @param section 段定义
     * @returns 取消注册函数
     */
    section(section: { name: string; text: string }): () => void {
      this.sections.push(section);
      return () => undefined;
    }

    /**
     * 装配（只返回已注册段）
     *
     * @returns 装配结果
     */
    async assemble(): Promise<{ sections: Array<{ name: string; text: string }> }> {
      return { sections: [...this.sections] };
    }
  };
}

/** 挂载用的服务导入器桩 */
const importer: DshHostServiceImporter = async () => ({
  invariants: {
    default: class {
      /**
       * 构造即注册
       *
       * @param ctx 宿主 Context
       */
      constructor(ctx: Context) {
        (ctx as unknown as { provide: (n: string, v: unknown) => void }).provide('invariants', this);
      }
    },
  },
  sessionProjection: {
    default: class {
      /** 注册表（诊断读取用） */
      readonly registrations = new Map<string, unknown>();

      /**
       * 构造即注册
       *
       * @param ctx 宿主 Context
       */
      constructor(ctx: Context) {
        (ctx as unknown as { provide: (n: string, v: unknown) => void }).provide(
          'sessionProjections',
          this,
        );
      }
    },
  },
  systemPrompt: { default: makeSystemPromptStub() },
});
afterEach(() => {
  resetDshHostServices();
});

describe('官方能力服务挂载', () => {
  it('三个服务都挂到根 Context 上', async () => {
    const { ctx, provided } = makeContextStub();
    await mountDshHostServices(ctx, importer);
    expect(provided.has('invariants')).toBe(true);
    expect(provided.has('sessionProjections')).toBe(true);
    expect(provided.has('systemPrompt')).toBe(true);
  });

  it('未挂载时投影键与插件提示词段均为空', async () => {
    expect(listSessionProjectionKeys()).toEqual([]);
    expect(await readPluginPromptSections()).toEqual([]);
  });

  it('新版线移除 invariants 时跳过该服务而不阻断其余挂载', async () => {
    // info 新版线已不发布 dsh-invariants：导入器不提供该模块时不得抛错
    const { sessionProjection, systemPrompt } = (await importer()) as {
      sessionProjection: DshHostServiceModules['sessionProjection'];
      systemPrompt: DshHostServiceModules['systemPrompt'];
    };
    const withoutInvariants: DshHostServiceImporter = async () => ({
      sessionProjection,
      systemPrompt,
    });
    const { ctx, provided } = makeContextStub();
    await mountDshHostServices(ctx, withoutInvariants);
    expect(provided.has('invariants')).toBe(false);
    expect(provided.has('sessionProjections')).toBe(true);
    expect(provided.has('systemPrompt')).toBe(true);
  });

  it('fs / subprocess / shell 服务挂载并按 schema 补齐默认配置', async () => {
    const { ctx, provided } = makeContextStub();
    const receivedConfigs: Record<string, unknown>[] = [];
    /** 造一个带 Config schema 的服务桩 */
    const makeConfigured = (serviceName: string) =>
      class {
        /** Schemastery schema（补默认值） */
        static Config = (input: Record<string, unknown>) => ({ ...input, cwd: 'D:/ws', diffs: 1 });

        /**
         * 构造即注册并记录配置
         *
         * @param inner 宿主 Context
         * @param config 传入配置
         */
        constructor(inner: Context, config?: Record<string, unknown>) {
          receivedConfigs.push(config ?? {});
          (inner as unknown as { provide: (n: string, v: unknown) => void }).provide(
            serviceName,
            this,
          );
        }
      };
    await mountDshHostServices(ctx, async () => ({
      ...(await importer()),
      fsLocal: { default: makeConfigured('fs') },
      subprocessLocal: { default: makeConfigured('subprocess') },
      bashLocal: { default: makeConfigured('shell') },
    }));
    expect(provided.has('fs')).toBe(true);
    expect(provided.has('subprocess')).toBe(true);
    expect(provided.has('shell')).toBe(true);
    // info 带 Config 的服务默认值已补齐；无 Config 的服务按空配置构造
    const withSchema = receivedConfigs.filter((config) => 'cwd' in config);
    expect(withSchema).toHaveLength(2);
    expect(withSchema.every((config) => config.cwd === 'D:/ws')).toBe(true);
  });

  it('shellEnv 插件形态经 Loader 挂载', async () => {
    const { ctx } = makeContextStub();
    const created: Array<{ name: string }> = [];
    // info ctx.loader 由运行时提供，此处补桩验证插件形态走 Loader 路径
    (ctx as unknown as { loader: unknown }).loader = {
      create: async (entry: { name: string }) => {
        created.push(entry);
        return 'entry-id';
      },
    };
    await mountDshHostServices(ctx, async () => ({
      ...(await importer()),
      shellEnv: { apply: () => undefined },
    }));
    expect(created.map((entry) => entry.name)).toEqual(['@deepseek-ai/dsh-shell-env']);
  });

  it('agents 与 goals 服务挂载到根 Context', async () => {
    const { ctx, provided } = makeContextStub();
    await mountDshHostServices(ctx, async () => ({
      ...(await importer()),
      agents: {
        default: class {
          /**
           * 构造即注册
           *
           * @param inner 宿主 Context
           */
          constructor(inner: Context) {
            (inner as unknown as { provide: (n: string, v: unknown) => void }).provide('agents', this);
          }
        },
      },
      goals: {
        default: class {
          /** Schemastery schema（补默认值） */
          static Config = (input: Record<string, unknown>) => ({ ...input, defaultMaxGoalRounds: 256 });

          /**
           * 构造即注册
           *
           * @param inner 宿主 Context
           */
          constructor(inner: Context, config?: Record<string, unknown>) {
            (inner as unknown as { provide: (n: string, v: unknown) => void }).provide('goals', {
              self: this,
              config,
            });
          }
        },
      },
    }));
    expect(provided.has('agents')).toBe(true);
    // info goals 构造时按 schema 补齐默认轮次上限
    const goals = provided.get('goals') as { config?: Record<string, unknown> };
    expect(goals.config?.defaultMaxGoalRounds).toBe(256);
  });

  it('插件注册的提示词段可被宿主读取（空白段被过滤）', async () => {
    const { ctx, provided } = makeContextStub();
    await mountDshHostServices(ctx, importer);
    const service = provided.get('systemPrompt') as {
      section: (section: { name: string; text: string }) => void;
    };
    service.section({ name: 'plugin-a', text: '  插件提示词  ' });
    service.section({ name: 'plugin-empty', text: '   ' });
    expect(await readPluginPromptSections()).toEqual(['插件提示词']);
  });

  it('装配抛错时返回空数组，不冒泡到宿主', async () => {
    const { ctx } = makeContextStub();
    await mountDshHostServices(ctx, async () => ({
      ...(await importer()),
      systemPrompt: {
        default: class {
          /**
           * 构造即注册
           *
           * @param inner 宿主 Context
           */
          constructor(inner: Context) {
            (inner as unknown as { provide: (n: string, v: unknown) => void }).provide(
              'systemPrompt',
              this,
            );
          }

          /**
           * 故意抛错（验证宿主侧降级）
           *
           * @returns 不会返回
           */
          async assemble(): Promise<never> {
            throw new Error('boom');
          }
        },
      },
    }));
    expect(await readPluginPromptSections()).toEqual([]);
  });

  it('webServer 鉴权接线：回环请求放行（共享宿主 Peer），非回环不裁决', async () => {
    const { ctx } = makeContextStub();
    /** authorize 监听器（接线后可捕获） */
    let authorize: ((request: unknown) => unknown) | undefined;
    (ctx as unknown as Record<string, unknown>).on = (
      event: string,
      listener: (request: unknown) => unknown,
    ) => {
      if (event === 'webserver/authorize') {
        authorize = listener;
      }
      return () => undefined;
    };
    (ctx as unknown as Record<string, unknown>).effect = () => undefined;
    await mountDshHostServices(ctx, async () => ({
      ...(await importer()),
      webServer: {
        default: class {
          /**
           * 构造即注册
           *
           * @param inner 宿主 Context
           */
          constructor(inner: Context) {
            (inner as unknown as { provide: (n: string, v: unknown) => void }).provide(
              'webServer',
              this,
            );
          }
        },
      },
    }));
    expect(typeof authorize).toBe('function');
    // info 回环来源：官方 authorize 语义放行（allow + 宿主 owner Peer）
    const loopback = authorize?.({ socket: { remoteAddress: '127.0.0.1' } }) as {
      kind: string;
      peer?: { principal: { kind: string } };
    };
    expect(loopback.kind).toBe('allow');
    expect(loopback.peer?.principal.kind).toBe('owner');
    // info 非回环来源：不裁决（undefined 回落默认 deny）
    expect(authorize?.({ socket: { remoteAddress: '192.168.1.8' } })).toBeUndefined();
  });
});

describe('ensureSettingsRegisterCompat', () => {
  it('落盘前展开 volatile 活引用，读取仍返回活引用', async () => {
    const ctx = { settings: {} } as unknown as Context;
    ensureSettingsRegisterCompat(ctx);
    const settingsApi = (ctx as unknown as { settings: Record<string, unknown> }).settings;
    /** 兼容层注册出的命名空间句柄 */
    type SettingsHandle = {
      get: () => Record<string, { get: () => unknown }>;
      update: (patch: Record<string, unknown>) => Promise<Record<string, unknown>>;
    };
    const register = settingsApi.register as (ns: string, schema: unknown) => SettingsHandle;
    const handle = register(
      'demo-ns',
      Schema.object({ enabled: Schema.boolean().default(false).volatile() }),
    );
    await handle.update({ enabled: true });

    const dataHome = mockPath.join(mockOs.tmpdir(), `yuna-cordis-settings-${process.pid}`);
    const file = mockPath.join(dataHome, 'plugin-settings', 'demo-ns.json');
    // info 落盘的是普通值；若把活引用直接 stringify 会写成 {}
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ enabled: true });
    // info 读取仍按 schema 包装成活引用（插件保留引用读当前值的语义不变）
    expect(handle.get().enabled?.get()).toBe(true);

    fs.rmSync(dataHome, { recursive: true, force: true });
  });
});
