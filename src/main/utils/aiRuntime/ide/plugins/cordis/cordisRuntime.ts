/**
 * cordisRuntime — cordis 插件运行时内核（主进程内单例）。
 *
 * 职责：
 *   1. 建立 Loader 树根 Context（幂等单例），作为所有 cordis 插件的宿主
 *   2. 插件插拔：insertPlugin（Loader.create）/ removePlugin（Loader.remove）/ updatePluginConfig
 *   3. 崩溃隔离：插件 apply 或监听器抛错只落 fiber 错误与日志，不冒泡到宿主
 *   4. 错误订阅：onPluginError 供上层（插件面板/诊断）收集加载失败
 *
 * 设计约束（design.md RD1 / Spike H1+M3 实证）：
 *   - 直接依赖 @deepseek-ai/cordis 公开包，不使用别名
 *   - 主进程原地加载外部 ESM（Node 24 require(esm) / 动态 import 均可）
 *   - ctx.plugin(Loader) 是异步的，必须 await 后才能取 ctx.loader
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import type { Context } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';

import { aiLogger } from '../../../../logger';
import { attachCordisServices, releaseCordisPluginServices, resetCordisServiceHost, runInPluginScope } from './services/cordisServiceHost';
import { installOfficialToolsCompat } from './services/cordisToolsHostBridge';
import { installOfficialCommandsCompat } from './services/cordisCommandsHostBridge';
import { installOfficialSkillsCompat } from './services/cordisSkillsHostBridge';
import { installOfficialSubprocessCompat } from './services/cordisSubprocessHostBridge';
import { mountCordisLogger } from './cordisLoggerAdapter';
import { clearDshPetRuntimeState } from './cordisWebServerOrigin';
import { registerCordisResolveHook, createCordisHostModuleLoader, ensureCordisCompatModules } from './cordisResolveHook';
import { createTrackedModuleLoader, resetCordisModuleReloadState, runWithCordisModuleEntry } from './cordisModuleReload';
import { mountDshHostServices, resetDshHostServices } from './services/cordisHostServiceMount';
import { bindDshRootContext, prepareDshFacadeScopeAnchor } from './services/dshSessionCompat';
import { syncIdeProvidersToCordis, resetProjectionSignature } from './services/cordisLlmPiAiBridge';
import { resetFsObservations } from './cordisFsIntentBridge';
import { startPluginClientModuleRegistry, stopPluginClientModuleRegistry } from './pluginClientModuleRegistry';
import { clearActivationRecords, findInstallDirByPluginId } from './cordisActivationRegistry';
import { resetMountedBundleRows } from './services/cordisBundleMount';
import {
  findComposedLoaderEntry,
  resetHostCompositionState,
  resolveHostCompositionConfigPath,
} from './cordisHostComposition';
import { enqueueCordisLifecycle } from './cordisLifecycleQueue';
import { invalidateClientEntriesResponseCache } from '../pluginClientRuntimeCache';
import { registerGuiToolsBuiltin, resetGuiToolsBuiltin } from './gui/guiToolsBuiltin';
import { registerCuaFlowBuiltin } from './cuaFlow/cuaFlowBuiltin';
// info GuiToolsHost 类型引用（resolveGuiToolsHost 返回契约；type-only 无运行时回路）
import type { GuiToolsHost } from './gui/guiPlugin';
import { getSharedPluginState } from '../sharedPluginState';
import type {
  CordisModuleLoader,
  CordisPluginEntry,
  CordisPluginErrorEvent,
  CordisPluginLoadResult,
  CordisRuntimeOptions,
} from './cordisRuntime.types';

/** cordis 运行时可变态（跨 chunk 共享单例，整个进程仅保留一份运行时状态） */
const runtimeState = getSharedPluginState('cordisRuntime.state', () => ({
  /** cordis 根 Context（进程级单例） */
  rootCtx: undefined as Context | undefined,
  /** 运行时初始化中的并发去重 Promise */
  startingPromise: undefined as Promise<void> | undefined,
  /** 启动批次号（dispose 递增，用于作废进行中的启动） */
  startBatch: 0,
  /** 已插入插件的 id 集合（幂等判重） */
  insertedPluginIds: new Set<string>(),
  /** 业务 id → Loader 条目 id 映射（Loader 条目 id 可能带父级前缀） */
  loaderIdByPluginId: new Map<string, string>(),
  /** 插件错误订阅者 */
  errorSubscribers: new Set<(event: CordisPluginErrorEvent) => void>(),
  /** 进行中的 provider 投影刷新（in-flight 去重：设置/账号高频变更时合并为一次执行） */
  projectionRefreshTask: undefined as Promise<void> | undefined,
  /** 官方 tools 服务包装监听取消函数 */
  disposeOfficialToolsCompat: undefined as (() => void) | undefined,
  /** 官方 commands 服务包装监听取消函数 */
  disposeOfficialCommandsCompat: undefined as (() => void) | undefined,
  /** 官方 skills 服务包装监听取消函数 */
  disposeOfficialSkillsCompat: undefined as (() => void) | undefined,
  /** 官方 subprocess 服务包装监听取消函数 */
  disposeOfficialSubprocessCompat: undefined as (() => void) | undefined,
}));
/**
 * 把任务排入插件生命周期串行队列（前序失败/卡死不影响后续）
 *
 * @param name 任务名（诊断日志用）
 * @param task 待执行任务
 * @returns 任务结果
 */
function enqueueLifecycle<T>(name: string, task: () => Promise<T>): Promise<T> {
  return enqueueCordisLifecycle(name, task);
}

/**
 * 把任意异常归一为 Error 实例
 *
 * @param value 原始抛出值
 * @returns 归一后的 Error
 */
function toError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }
  return new Error(typeof value === 'string' ? value : JSON.stringify(value));
}

/**
 * 读取 fiber 当前状态码（非 ACTIVE 视为未激活）
 *
 * @param entry Loader 条目
 * @returns 状态码；无法读取时返回 undefined
 */
function readFiberState(entry: unknown): number | undefined {
  const fiber = (entry as { fiber?: { state?: unknown } }).fiber;
  return typeof fiber?.state === 'number' ? fiber.state : undefined;
}

/**
 * 读取 fiber 错误信息
 *
 * @param entry Loader 条目
 * @returns 错误对象；无错误时返回 undefined
 */
function readFiberError(entry: unknown): Error | undefined {
  const fiber = (entry as { fiber?: { _error?: unknown } }).fiber;
  return fiber?._error ? toError(fiber._error) : undefined;
}

/**
 * cordis fiber 激活态常量（EntryTree Fiber.state）
 * 2 = ACTIVE；其余（PENDING/FAILED/DISPOSED 等）均视为未激活
 */
const FIBER_ACTIVE = 2;

/**
 * 描述 Loader 条目的内部形态（未激活诊断用）
 *
 * @param entry Loader 条目
 * @returns 条目关键字段的可读描述
 */
function describeEntry(entry: unknown): string {
  if (!entry || typeof entry !== 'object') {
    return `non-object: ${String(entry)}`;
  }
  const record = entry as Record<string, unknown>;
  const fiber = record.fiber as { state?: unknown; uid?: unknown; _error?: unknown } | undefined;
  return `keys=[${Object.keys(record).join(',')}] fiber=${
    fiber
      ? `present state=${String(fiber.state)} uid=${String(fiber.uid)} err=${String(fiber._error)}`
      : 'absent'
  } initTask=${String(record._initTask)}`;
}

/**
 * 直接导入插件模块并读取其导出面（未激活诊断用）
 *
 * @param modulePath 插件模块地址（file URL）
 * @returns 导入结果：成功给导出键与 inject，失败给错误文本
 */
async function probeModuleSurface(
  modulePath: string,
): Promise<{ ok: boolean; keys: string[]; inject: string[]; error?: string }> {
  try {
    const module = (await import(/* @vite-ignore */ modulePath)) as Record<string, unknown>;
    const plugin = ((module.default ?? module) as { inject?: unknown }) ?? {};
    const inject = Array.isArray(plugin.inject)
      ? plugin.inject.filter((name): name is string => typeof name === 'string')
      : plugin.inject && typeof plugin.inject === 'object'
        ? Object.keys(plugin.inject as Record<string, unknown>)
        : [];
    return { ok: true, keys: Object.keys(module), inject };
  } catch (error) {
    return { ok: false, keys: [], inject: [], error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 读取插件模块声明的 inject 服务键
 *
 * 未激活（PENDING）的 fiber 在 Loader 条目上读不到 runtime.callback，因此这里
 * 直接按模块地址取导出（模块已被 Loader 导入，命中模块缓存，无额外开销）。
 *
 * @param modulePath 插件模块地址（file URL）
 * @returns 依赖声明的服务键（数组或对象形态均归一）
 */
async function readDeclaredInject(modulePath: string): Promise<string[]> {
  try {
    const module = (await import(/* @vite-ignore */ modulePath)) as { default?: unknown };
    const plugin = (module.default ?? module) as { inject?: unknown };
    const inject = plugin?.inject;
    if (Array.isArray(inject)) {
      return inject.filter((name): name is string => typeof name === 'string');
    }
    if (inject && typeof inject === 'object') {
      return Object.keys(inject as Record<string, unknown>);
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * 列出条目插件声明但当前尚未提供的服务键（未激活原因诊断）
 *
 * PENDING 的 fiber 通常是在等 inject 声明的服务；官方宿主不会给出缺失清单，
 * 这里按运行时真实属性探测补上，避免「装上但不可用」只能靠猜。
 *
 * @param entry Loader 条目
 * @param modulePath 插件模块地址（条目上读不到 callback 时的兜底来源）
 * @returns 缺失服务键
 */
async function listMissingInjectedServices(entry: unknown, modulePath: string): Promise<string[]> {
  const callback = (entry as { fiber?: { runtime?: { callback?: unknown } } })?.fiber?.runtime?.callback;
  const inject = (callback as { inject?: unknown } | undefined)?.inject;
  const names = Array.isArray(inject)
    ? inject.filter((name): name is string => typeof name === 'string')
    : inject && typeof inject === 'object'
      ? Object.keys(inject as Record<string, unknown>)
      : await readDeclaredInject(modulePath);
  if (names.length === 0 || !runtimeState.rootCtx) {
    return [];
  }
  const probe = runtimeState.rootCtx as unknown as Record<string, unknown>;
  return names.filter((name) => probe[name] === undefined);
}

/**
 * cordis Loader 服务面（运行时由 Loader 插件提供，新版类型面不再声明 ctx.loader）
 */
interface CordisLoaderService {
  /** 创建并挂载插件条目 */
  create(entry: unknown): Promise<string>;
  /** 等待装载队列收敛 */
  await(): Promise<void>;
  /** 解析条目（读取 fiber 状态与错误） */
  resolve(id: string): unknown;
  /** 移除条目 */
  remove(id: string): Promise<void>;
  /** 更新条目（配置热更） */
  update(id: string, patch: { config?: unknown }): Promise<void>;
  /** 内部导入实现（可替换模块加载器） */
  internal?: CordisModuleLoader;
  /** 枚举 Loader 全部条目（官方 entries()；可选，测试替身可不实现） */
  entries?(): Iterable<unknown>;
}

/**
 * 读取根 Context 上的 Loader 服务
 *
 * @param ctx cordis Context
 * @returns Loader 服务；未挂载时 undefined
 */
function getLoader(ctx: Context): CordisLoaderService | undefined {
  return (ctx as unknown as { loader?: CordisLoaderService }).loader;
}

export {
  appendCordisModuleRev,
  applyCordisModuleRevision,
  collectStaticLocalDependencies,
  createTrackedModuleLoader,
  readCordisModuleDependencies,
  recordCordisModuleDependency,
} from './cordisModuleReload';
export type { CordisPluginModuleDependencies } from './cordisModuleReload';
/**
 * 注册官方 Loader 内置载体（`cordis:group` / `cordis:include`）
 *
 * 官方 dsh 启动器把两者作为 Loader 的 builtins 直接注入（dsh-app-boot 的
 * `builtins = { group: Group, include: Include }`）；缺口会让 group 型 bundle
 * （如 dsh-mnemon/bundle：`new Group(ctx, entries)`）在 init 阶段直接抛错。
 *
 * 失败只告警：缺 group 只影响 group 型插件，不影响其余运行时。
 *
 * @param ctx 根 Context（须已挂载 Loader）
 */
async function registerLoaderBuiltins(ctx: Context): Promise<void> {
  const loader = getLoader(ctx) as
    | (CordisLoaderService & { builtins?: Record<string, unknown> })
    | undefined;
  if (!loader) {
    return;
  }
  const builtins = loader.builtins ?? (loader.builtins = Object.create(null) as Record<string, unknown>);
  const carriers: Array<[string, string]> = [
    ['group', '@deepseek-ai/cordis-plugin-group'],
    ['include', '@deepseek-ai/cordis-plugin-include'],
  ];
  for (const [name, specifier] of carriers) {
    if (builtins[name]) {
      continue;
    }
    try {
      const module = (await import(/* @vite-ignore */ specifier)) as { default?: unknown };
      const carrier = module.default ?? module;
      if (carrier) {
        builtins[name] = carrier;
      }
    } catch (error) {
      aiLogger.warn(
        `[cordis] Loader builtin "${name}" 注册失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  aiLogger.info(`[cordis] Loader builtins 就绪: ${Object.keys(builtins).join(',') || '空'}`);
}

/**
 * 注册 GUI 结构化工具 builtin（cordis:gui-tools；Loader builtins 就绪后、bundle 行挂载前调用）
 *
 * 注册必须早于 bundle 行挂载：preset 定义（preset-gui 行）在行挂载期 eager activate，
 * 届时 PresetTree 经 ctx.loader.builtins 解析 `cordis:gui-tools`，晚注册会让行导入
 * 永远 miss（entry 死亡，audit 报 never started）。宿主依赖（官方 tools 服务 +
 * sharp 裁剪）由插件 inject ['tools'] 声明官方 pending 语义惰性等待。
 *
 * @param ctx 根 Context（须已挂载 Loader 服务）
 */
function registerGuiToolsBuiltinSafe(ctx: Context): void {
  try {
    // info 必须传官方 Loader 实例：tree.import 经 ctx.loader.builtins 解析 cordis: 名称；
    //      传 ctx 会在 ctx 对象上另建 builtins 表，preset 导入永远查不到
    const registered = registerGuiToolsBuiltin(ctx.loader, {
      resolveHost: () => resolveGuiToolsHost(ctx),
    });
    if (registered) {
      const builtins = (ctx.loader as unknown as { builtins?: Record<string, unknown> }).builtins;
      aiLogger.info(
        `[cordis] gui-tools builtin 已注册（builtins: ${builtins ? Object.keys(builtins).join(',') : '∅'}）`,
      );
    }
  } catch (error) {
    aiLogger.warn(
      `[cordis] gui-tools builtin 注册失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 注册 cua_flow 批处理 builtin（cordis:cua-flow；Loader builtins 就绪后、bundle 行挂载前调用）。
 *
 * @param ctx 根 Context（须已挂载 Loader 服务）
 */
function registerCuaFlowBuiltinSafe(ctx: Context): void {
  try {
    const registered = registerCuaFlowBuiltin(ctx.loader);
    if (registered) {
      aiLogger.info('[cordis] cua-flow builtin 已注册');
    }
  } catch (error) {
    aiLogger.warn(
      `[cordis] cua-flow builtin 注册失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** sharp 截图裁剪（gui_zoom 宿主实现；动态导入失败时 gui_zoom 报 CROP_UNAVAILABLE） */
type SharpCropModule = (
  input: Buffer,
) => {
  extract: (region: { left: number; top: number; width: number; height: number }) => {
    png: () => { toBuffer: () => Promise<Buffer> };
  };
};

/** 懒加载的 sharp 模块（裁剪用；失败缓存 undefined） */
let sharpModule: SharpCropModule | undefined;

/**
 * 解析 sharp 裁剪模块（动态导入；失败返回 undefined 并告警一次）
 *
 * @returns sharp 模块或 undefined
 */
async function loadSharpCrop(): Promise<SharpCropModule | undefined> {
  if (sharpModule !== undefined) {
    return sharpModule;
  }
  try {
    const mod = (await import(/* @vite-ignore */ 'sharp')) as { default?: SharpCropModule };
    sharpModule = mod.default ?? (mod as unknown as SharpCropModule);
    return sharpModule;
  } catch (error) {
    aiLogger.warn(
      `[cordis] gui-tools 裁剪依赖 sharp 加载失败: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/**
 * 解析 GUI 工具宿主依赖（官方 tools 服务 + sharp 裁剪封装）
 *
 * @param ctx 根 Context
 * @returns 宿主依赖；tools 服务未就绪时 undefined
 */
function resolveGuiToolsHost(ctx: Context): GuiToolsHost | undefined {
  const toolsService = (ctx as unknown as Record<string, unknown>).tools;
  if (!toolsService || typeof (toolsService as { execute?: unknown }).execute !== 'function') {
    return undefined;
  }
  return {
    // info 根 ctx.tools 即官方 ToolsService 单例（运行时形态满足 GuiToolsHost 契约）
    toolsService: toolsService as GuiToolsHost['toolsService'],
    // info sharp 裁剪封装：gui_zoom 宿主实现（模块懒加载，失败时缺省行为）
    cropImage: async (input) => {
      const sharp = await loadSharpCrop();
      if (!sharp) {
        throw new Error('sharp 裁剪模块不可用');
      }
      const buf = await sharp(input.data)
        .extract({ left: Math.round(input.region.x), top: Math.round(input.region.y), width: Math.round(input.region.width), height: Math.round(input.region.height) })
        .png()
        .toBuffer();
      return { data: buf, width: Math.round(input.region.width), height: Math.round(input.region.height) };
    },
  };
}

/** 重置 GUI 工具 builtin（runtime dispose 时调用） */
function resetGuiToolsBuiltinSafe(): void {
  resetGuiToolsBuiltin();
}

/**
 * 把自定义模块加载器挂到 Loader 上（Loader 内部导入优先走 internal.import）
 *
 * @param ctx 根 Context
 * @param moduleLoader 自定义模块加载器
 */
function attachModuleLoader(ctx: Context, moduleLoader: CordisModuleLoader): void {
  const loader = getLoader(ctx);
  if (!loader) {
    throw new Error('cordis loader service not available after plugin mount');
  }
  loader.internal = {
    import: (specifier: string, baseUrl?: string) => moduleLoader.import(specifier, baseUrl),
  };
}

/**
 * 读取宿主解析锚点（应用根；非 Electron 环境回落进程工作目录）
 *
 * @returns 锚点绝对路径
 */
function safeAppAnchor(): string {
  try {
    return app?.getAppPath?.() ?? process.cwd();
  } catch {
    return process.cwd();
  }
}

/**
 * Loader 解析基址（官方目录 file URL 口径，尾斜杠结尾）
 *
 * preset 装配链（mountPreset 的 prepareProfileEntries parentURL、
 * EntryTree 内部解析）要求 URL 形态；宿主模块加载器已兼容目录路径与 file URL。
 *
 * @param dir 基址目录
 * @returns 带尾斜杠的 file URL
 */
function toLoaderBaseUrl(dir: string): string {
  return `${pathToFileURL(path.resolve(dir)).href}/`;
}

/**
 * 启动 cordis 运行时（幂等单例，并发调用共享同一次初始化）
 *
 * @param options 运行时选项（cordis.yml 路径与模块解析基址）
 */
export async function startCordisRuntime(options: CordisRuntimeOptions): Promise<void> {
  if (runtimeState.rootCtx) {
    return;
  }
  if (runtimeState.startingPromise) {
    return runtimeState.startingPromise;
  }
  // info 记录本次初始化批次：dispose 期间产生的启动结果不得写回（否则运行时被复活）
  const batch = ++runtimeState.startBatch;
  runtimeState.startingPromise = (async () => {
    // info 动态导入 cordis 内核（纯 ESM 包，避免 CJS 静态 import 的转译问题）
    const { Context: CordisContext } = await import('@deepseek-ai/cordis');
    const ctx = new CordisContext();
    // info 内部日志接主日志：插件导入失败等内部错误不再静默丢失
    mountCordisLogger(ctx);
    // info 宿主兜底解析 hook（最后防线）：插件图内裸 specifier 缺失时按应用根重试
    await registerCordisResolveHook({ anchorDir: safeAppAnchor() });
    // info 挂载 Loader 作为 Service（await 后 ctx.loader 才可用）
    // info Loader.Config 只接受 baseUrl：作为相对 specifier 的解析基址
    // info 官方语义是目录 file URL（尾斜杠）：preset 装配的 createRequire(parentURL)
    //      与 mountPreset 的 parentURL 消费点都要求 URL 形态；宿主模块加载器兼容两种形态
    await ctx.plugin(Loader, { baseUrl: toLoaderBaseUrl(options.baseDir) });
    // info 官方 Loader 内置载体（cordis:group / cordis:include）：group 型 bundle 依赖
    await registerLoaderBuiltins(ctx);
    // info GUI 结构化工具 builtin：必须早于 bundle 行挂载——preset 定义（preset-gui 行）
    //      在行挂载期 eager activate，届时 tree.import('cordis:gui-tools') 需查 builtins；
    //      注册失败只告警（fail-closed）
    registerGuiToolsBuiltinSafe(ctx);
    // info CUA 批量工具 builtin：由 cua-runtime 组行在 Windows 启用时加载
    registerCuaFlowBuiltinSafe(ctx);
    // info 宿主侧服务面（tools/commands/skills）：插件 inject 后可读写
    // info bundle 行模式由官方 dsh-tools/dsh-commands/dsh-skill 提供对应服务，宿主不重复 provide；旧直挂路径保留旧式适配器
    const bundleRows = options.bundleRowMount !== false;
    attachCordisServices(ctx, { legacyTools: !bundleRows, skipCommands: bundleRows, skipSkills: bundleRows });
    if (bundleRows) {
      // info 在官方行挂载前安装监听：同步捕获 ToolsService 实例并包装 register（兼容宿主简化工具 + 投影贡献表）
      runtimeState.disposeOfficialToolsCompat?.();
      runtimeState.disposeOfficialToolsCompat = installOfficialToolsCompat(ctx);
      // info 同步捕获 CommandRuntime 实例并包装 register（官方 scope 分层注册 + 投影贡献表）
      runtimeState.disposeOfficialCommandsCompat?.();
      runtimeState.disposeOfficialCommandsCompat = installOfficialCommandsCompat(ctx);
      // info 同步捕获 SkillRegistry 实例并包装 register（官方 SkillRegistry 契约 + 投影贡献表）
      runtimeState.disposeOfficialSkillsCompat?.();
      runtimeState.disposeOfficialSkillsCompat = installOfficialSkillsCompat(ctx);
      // info 同步捕获 SubprocessRuntime 实例并包装 spawn：Electron 主进程内以 node 模式拉起官方子进程
      runtimeState.disposeOfficialSubprocessCompat?.();
      runtimeState.disposeOfficialSubprocessCompat = installOfficialSubprocessCompat(ctx);
    }
    // info 官方能力服务：bundle 行驱动挂载为缺省主路径（官方组合数据面，真机验证与直挂等价）；
    // info YUNA_CORDIS_BUNDLE_ROWS=0 可回落旧直挂路径（回滚口）
    await mountDshHostServices(ctx, options.hostServiceImporter, {
      bundleRows,
      includeConfigPath: options.includeConfigPath ?? resolveHostCompositionConfigPath(),
    });
    // info IDE provider 账号投影进官方 llm-pi-ai 路由：dsh 插件对话（如 dsh-pet）与 IDE
    //      模型体系共用凭据与端点（失败不阻断启动，但 dispose 必须等待在途投影收束）
    const projectionTask = syncIdeProvidersToCordis(ctx)
      .then(() => undefined)
      .catch((error: unknown) => {
        aiLogger.warn(
          `[cordis] IDE provider 投影失败: ${error instanceof Error ? error.message : String(error)}`,
        );
      })
      .finally(() => {
        if (runtimeState.projectionRefreshTask === projectionTask) {
          runtimeState.projectionRefreshTask = undefined;
        }
      });
    runtimeState.projectionRefreshTask = projectionTask;
    // info 宿主可替换模块加载器（测试沙箱无原生动态 import 时必须注入）
    // info 统一包一层依赖追踪加载器：记录静态依赖并按变更版本号失效模块缓存
    const baseModuleLoader = options.moduleLoader
      ?? createCordisHostModuleLoader(ensureCordisCompatModules());
    attachModuleLoader(ctx, createTrackedModuleLoader(baseModuleLoader));
    if (batch !== runtimeState.startBatch) {
      // info 启动期间已被 dispose：丢弃本次结果并回收刚建好的 fiber
      runtimeState.disposeOfficialToolsCompat?.();
      runtimeState.disposeOfficialToolsCompat = undefined;
      runtimeState.disposeOfficialCommandsCompat?.();
      runtimeState.disposeOfficialCommandsCompat = undefined;
      runtimeState.disposeOfficialSkillsCompat?.();
      runtimeState.disposeOfficialSkillsCompat = undefined;
      runtimeState.disposeOfficialSubprocessCompat?.();
      runtimeState.disposeOfficialSubprocessCompat = undefined;
      await ctx.fiber.dispose().catch(() => undefined);
      return;
    }
    runtimeState.rootCtx = ctx;
    // info 门面 scope 锚点：声明核心服务注入，再绑定根上下文升级门面 scope
    await prepareDshFacadeScopeAnchor(ctx);
    if (batch !== runtimeState.startBatch) {
      // info 等待锚点期间已被 dispose：清掉锚点并放弃绑定，避免启动结果在回收后复活
      bindDshRootContext(undefined);
      return;
    }
    bindDshRootContext(ctx);
    // info 客户端模块增量注册表：以 Loader 条目为唯一来源，条目变化微任务 reconcile
    try {
      const registry = startPluginClientModuleRegistry(ctx);
      // info 图变化后入口响应缓存失效并通知 IDE 窗口重新拉取（启动初始扫描不广播）
      registry.onGraphChanged(() => {
        invalidateClientEntriesResponseCache();
        void import('../../../../routerWin/ide/yunaAppWindow')
          .then((mod) => mod.broadcastToYunaWindows('yuna-shell:pluginsChanged'))
          .catch(() => undefined);
      });
    } catch (error) {
      aiLogger.warn(
        `[cordis] client module registry start failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    aiLogger.info(`[cordis] runtime started (baseDir=${options.baseDir})`);
  })();
  try {
    await runtimeState.startingPromise;
  } finally {
    runtimeState.startingPromise = undefined;
  }
}

/**
 * 启动宿主 cordis 运行时（内置组合行的缺省启动入口）
 *
 * 无已安装生态插件时，宿主内置组合行（CUA 开关/服务、工具面、客户端槽位面）
 * 仍需常驻挂载；与插件激活共用同一幂等启动链，重复调用复用同一 root Context。
 */
export async function ensureCordisHostRuntimeStarted(): Promise<void> {
  if (runtimeState.rootCtx) {
    return;
  }
  const anchor = safeAppAnchor();
  await startCordisRuntime({
    filename: path.join(anchor, 'cordis.yml'),
    baseDir: anchor,
    // info 回滚口：YUNA_CORDIS_BUNDLE_ROWS=0 回落旧直挂路径（缺省走官方组合行驱动）
    bundleRowMount: process.env.YUNA_CORDIS_BUNDLE_ROWS !== '0',
  });
}

/** 进行中的 provider 投影刷新（in-flight 去重：设置/账号高频变更时合并为一次执行） */

/**
 * 实时刷新 IDE provider 投影（设置/账号变更触发；runtime 未启动时静默跳过）
 *
 * settingsRpc 在 roleModels/models 域与账号路由变更后动态 import 调用本函数，
 * 让「外部插件专用模型」等设置无需重启立即生效。并发调用共享同一 in-flight 任务。
 */
export function refreshIdeProviderProjection(): Promise<void> {
  if (!runtimeState.rootCtx) {
    // info runtime 未启动（无插件激活）：投影无承载面，记 debug 便于排障「改设置无投影日志」
    aiLogger.info('[cordis] IDE provider 投影刷新跳过：cordis runtime 未启动（无激活插件）');
    return Promise.resolve();
  }
  if (runtimeState.projectionRefreshTask) {
    return runtimeState.projectionRefreshTask;
  }
  runtimeState.projectionRefreshTask = syncIdeProvidersToCordis(runtimeState.rootCtx)
    .then(() => {
      aiLogger.info('[cordis] IDE provider 投影已按设置/账号变更实时刷新');
    })
    .catch((error: unknown) => {
      aiLogger.warn(
        `[cordis] IDE provider 投影刷新失败: ${error instanceof Error ? error.message : String(error)}`,
      );
    })
    .finally(() => {
      runtimeState.projectionRefreshTask = undefined;
    });
  return runtimeState.projectionRefreshTask;
}

/**
 * 停止 cordis 运行时并回收全部插件（测试与热重启用）
 */
export async function disposeCordisRuntime(): Promise<void> {
  // info 递增批次作废进行中的启动，避免 dispose 后被复活
  runtimeState.startBatch += 1;
  const pendingStart = runtimeState.startingPromise;
  runtimeState.startingPromise = undefined;
  runtimeState.disposeOfficialToolsCompat?.();
  runtimeState.disposeOfficialToolsCompat = undefined;
  runtimeState.disposeOfficialCommandsCompat?.();
  runtimeState.disposeOfficialCommandsCompat = undefined;
  runtimeState.disposeOfficialSkillsCompat?.();
  runtimeState.disposeOfficialSkillsCompat = undefined;
  runtimeState.disposeOfficialSubprocessCompat?.();
  runtimeState.disposeOfficialSubprocessCompat = undefined;
  const pendingProjection = runtimeState.projectionRefreshTask;
  if (pendingProjection) await pendingProjection;
  if (!runtimeState.rootCtx) {
    // info 无根 Context 也需清空过程态（启动失败/未启动时可能残留宿主服务）
    stopPluginClientModuleRegistry();
    clearActivationRecords();
    resetMountedBundleRows();
    resetHostCompositionState();
    resetCordisServiceHost();
    resetDshHostServices();
    resetFsObservations();
    resetCordisModuleReloadState();
    resetGuiToolsBuiltinSafe();
    if (pendingStart) {
      // info 等在途启动在批次校验处自行收尾，避免回收结果被启动链继续使用
      await pendingStart.catch(() => undefined);
    }
    return;
  }
  const ctx = runtimeState.rootCtx;
  runtimeState.rootCtx = undefined;
  bindDshRootContext(undefined);
  stopPluginClientModuleRegistry();
  // info 运行时回收后激活记录与已挂载行不再有效，统一清空避免残留真值
  clearActivationRecords();
  resetMountedBundleRows();
  resetHostCompositionState();
  // info 先快照已插入插件，清空索引后再逐个回收宿主侧贡献
  const pluginIds = [...runtimeState.insertedPluginIds];
  runtimeState.insertedPluginIds.clear();
  runtimeState.loaderIdByPluginId.clear();
  try {
    // info 卸载根 fiber（Loader 及其下全部条目随 fiber dispose 回收）
    await ctx.fiber.dispose();
  } catch (error) {
    aiLogger.warn('[cordis] dispose runtime failed:', toError(error).message);
  }
  // info 清空全部插件贡献（fiber dispose 不会自动撤销宿主侧注册表条目）
  for (const pluginId of pluginIds) {
    releaseCordisPluginServices(pluginId);
  }
  resetCordisServiceHost();
  resetDshHostServices();
  resetFsObservations();
  resetCordisModuleReloadState();
  resetGuiToolsBuiltinSafe();
  // info 端点发现文件随 runtime 回收（pid 匹配才删，生态插件不再命中已关闭的端口）
  clearDshPetRuntimeState();
  // info 投影过程态回收：签名缓存重置（下次启动必然投影），in-flight 刷新作废
  resetProjectionSignature();
  runtimeState.projectionRefreshTask = undefined;
  if (pendingStart) {
    // info 等在途启动完成批次校验并放弃绑定
    await pendingStart.catch(() => undefined);
  }
}

/**
 * 读取根 Context（未启动时返回 undefined）
 *
 * @returns cordis 根 Context
 */
export function getRootCtx(): Context | undefined {
  return runtimeState.rootCtx;
}

/**
 * 插入并激活一个 cordis 插件
 *
 * @param entry 插件条目（id / modulePath / config）
 * @returns 加载结果（active 表示 fiber 是否进入 ACTIVE）
 */
export async function insertPlugin(entry: CordisPluginEntry): Promise<CordisPluginLoadResult> {
  // info 串行化：判重与创建之间不得插入其它生命周期操作
  return enqueueLifecycle(`insert:${entry.id}`, () => insertPluginUnsafe(entry));
}

/**
 * 插入插件的串行实现（外部请走 insertPlugin）
 *
 * @param entry 插件条目
 * @returns 加载结果
 */
async function insertPluginUnsafe(entry: CordisPluginEntry): Promise<CordisPluginLoadResult> {
  if (!runtimeState.rootCtx) {
    throw new Error('cordis runtime not started; call startCordisRuntime() first');
  }
  const loader = getLoader(runtimeState.rootCtx);
  if (!loader) {
    throw new Error('cordis loader service not available on root context');
  }
  if (runtimeState.insertedPluginIds.has(entry.id)) {
    return { id: entry.id, active: true };
  }
  let createdId: string | undefined;
  try {
    // info Loader.create 会导入模块并挂载插件（配置经 Schemastery 校验）
    // info 全程包在插件作用域与入口追踪上下文内：服务注册归属正确插件、依赖归集到入口
    createdId = await runWithCordisModuleEntry(entry.modulePath, () => runInPluginScope(entry.id, async () => {
      aiLogger.info(`[cordis] plugin "${entry.id}" loader.create start`);
      const id = await loader.create({ name: entry.modulePath, config: entry.config });
      aiLogger.info(`[cordis] plugin "${entry.id}" loader.create done (id=${id}), awaiting queue`);
      await loader.await();
      aiLogger.info(`[cordis] plugin "${entry.id}" loader queue settled`);
      return id;
    }));
    const resolved = loader.resolve(createdId);
    const state = readFiberState(resolved);
    const fiberError = readFiberError(resolved);
    if (state === FIBER_ACTIVE) {
      runtimeState.insertedPluginIds.add(entry.id);
      // info 记录 Loader 真实条目 id（可能与业务 id 不同，卸载必须用它）
      runtimeState.loaderIdByPluginId.set(entry.id, createdId);
      return { id: entry.id, active: true };
    }
    // info 未激活：依赖缺席或配置非法，回收条目避免残留
    await loader.remove(createdId);
    releaseCordisPluginServices(entry.id);
    const missingServices = fiberError ? [] : await listMissingInjectedServices(resolved, entry.modulePath);
    // info 未激活诊断：条目内部形态 + 模块导入面留痕（PENDING / 导入期异常的根本原因只在条目里）
    const surface = fiberError ? undefined : await probeModuleSurface(entry.modulePath);
    const surfaceText = surface
      ? surface.ok
        ? `ok exports=[${surface.keys.join(',')}] inject=[${surface.inject.join(',')}]`
        : `FAIL ${surface.error ?? 'unknown'}`
      : 'skipped';
    aiLogger.info(
      `[cordis] plugin "${entry.id}" 未激活诊断: ${describeEntry(resolved)}; import=${surfaceText}`,
    );
    const reason = fiberError?.message
      ?? `fiber state=${String(state)} (not active)${
        missingServices.length > 0 ? `; 等待服务: ${missingServices.join(',')}` : ''
      }`;
    aiLogger.warn(`[cordis] plugin "${entry.id}" not active: ${reason}`);
    return { id: entry.id, active: false, reason };
  } catch (error) {
    // info 导入失败或配置非法：崩溃隔离，不向调用方抛出加载错误
    const normalized = toError(error);
    if (createdId) {
      try {
        await loader.remove(createdId);
      } catch {
        // info 回收失败可忽略（条目已随异常失效）
      }
    }
    releaseCordisPluginServices(entry.id);
    const reason = normalized.message;
    aiLogger.error(`[cordis] plugin "${entry.id}" failed to load: ${reason}`);
    emitPluginError({ id: entry.id, error: normalized });
    return { id: entry.id, active: false, reason };
  }
}

/** 读取插件命名空间的标准导出对象（兼容 default / __esModule 互操作形态） */
function normalizePluginModuleNamespace(namespace: unknown): Record<string, unknown> | undefined {
  if (!namespace || (typeof namespace !== 'object' && typeof namespace !== 'function')) {
    return undefined;
  }
  const namespaceRecord = namespace as Record<string, unknown>;
  let normalized: unknown = namespaceRecord.default ?? namespaceRecord;
  if (normalized && typeof normalized === 'object') {
    const normalizedRecord = normalized as Record<string, unknown>;
    if (normalizedRecord.__esModule) {
      normalized = normalizedRecord.default ?? normalizedRecord;
    }
  }
  const merged: Record<string, unknown> = { ...namespaceRecord };
  if (normalized && (typeof normalized === 'object' || typeof normalized === 'function')) {
    Object.assign(merged, normalized as Record<string, unknown>);
  }
  return merged;
}

/**
 * 读取已激活插件的模块导出（用于取插件声明的 Config schema 等静态项）
 *
 * @param id 插件 id
 * @returns 模块导出对象；未激活或不可读时 undefined
 */
export function readPluginExports(id: string): Record<string, unknown> | undefined {
  if (!runtimeState.rootCtx) {
    return undefined;
  }
  const loader = getLoader(runtimeState.rootCtx);
  if (!loader) {
    return undefined;
  }
  const loaderId = runtimeState.loaderIdByPluginId.get(id);
  try {
    // info 官方组合行位于 root Include 子树，不在根 Loader.store；按条目树遍历查找
    const entry = loaderId && runtimeState.insertedPluginIds.has(id)
      ? (loader.resolve(loaderId) as unknown as {
          fiber?: { runtime?: { Config?: unknown } };
          moduleNamespace?: unknown;
        })
      : (findComposedLoaderEntry(runtimeState.rootCtx, id) as unknown as {
          fiber?: { runtime?: { Config?: unknown } };
          moduleNamespace?: unknown;
        } | undefined);
    if (!entry) {
      return undefined;
    }
    const namespaceExports = normalizePluginModuleNamespace(entry.moduleNamespace);
    const runtimeConfig = entry.fiber?.runtime?.Config;
    if (!namespaceExports && runtimeConfig === undefined) {
      return undefined;
    }
    const exported: Record<string, unknown> = { ...(namespaceExports ?? {}) };
    // info 运行时 schema 以 registry 记录的 Config 为准（unwrapExports 丢失命名导出时仍可读取）
    if (runtimeConfig !== undefined) {
      exported.Config = runtimeConfig;
    }
    return exported;
  } catch {
    return undefined;
  }
}

/**
 * 移除已插入的插件（dispose 回收其全部 ctx 注册）
 *
 * @param id 插件 id
 */
export async function removePlugin(id: string): Promise<void> {
  // info 串行化：避免与并发启用交错时把新插件的贡献一并清空
  // info 无论条目是否仍在索引内，移除后统一回收宿主侧服务与贡献（幂等）
  return enqueueLifecycle(`remove:${id}`, async () => {
    try {
      await removePluginUnsafe(id);
    } finally {
      releaseCordisPluginServices(id);
    }
  });
}

/**
 * 移除插件的串行实现（外部请走 removePlugin）
 *
 * @param id 插件 id
 */
async function removePluginUnsafe(id: string): Promise<void> {
  if (!runtimeState.rootCtx) {
    return;
  }
  const loader = getLoader(runtimeState.rootCtx);
  if (!loader) {
    return;
  }
  if (!runtimeState.insertedPluginIds.has(id)) {
    return;
  }
  const loaderId = runtimeState.loaderIdByPluginId.get(id) ?? id;
  runtimeState.insertedPluginIds.delete(id);
  runtimeState.loaderIdByPluginId.delete(id);
  try {
    await loader.remove(loaderId);
    await loader.await();
  } catch (error) {
    aiLogger.warn(`[cordis] remove plugin "${id}" failed: ${toError(error).message}`);
  }
}

/**
 * 更新插件配置（volatile-only 字段热更 / 普通字段触发重挂）
 *
 * 语义：
 *   1. 串行执行，且在插件作用域内（重跑的 apply 注册归属正确插件）
 *   2. 先回收旧贡献再触发 Loader 更新：否则重跑注册会命中同名冲突导致 apply 失败
 *   3. 更新后插件会被重新 apply，贡献随之重建；失败则整体回滚为空集（可由上层重新启用）
 *
 * @param id 插件 id
 * @param config 新配置
 */
export async function updatePluginConfig(id: string, config: unknown): Promise<void> {
  return enqueueLifecycle(`update-config:${id}`, async () => {
    if (!runtimeState.rootCtx) {
      return;
    }
    // info 官方组合模式：主入口行由 root Include 管理，配置更新同步 patch 层并走 Loader 行更新
    const installDir = findInstallDirByPluginId(id);
    if (installDir) {
      const { updateComposedPluginConfig } = await import('./cordisPluginComposition');
      if (await updateComposedPluginConfig(installDir, config)) {
        return;
      }
    }
    const loader = getLoader(runtimeState.rootCtx);
    if (!loader || !runtimeState.insertedPluginIds.has(id)) {
      return;
    }
    const loaderId = runtimeState.loaderIdByPluginId.get(id) ?? id;
    // info 先撤销旧贡献：Loader 会重新 apply 插件，旧注册若不清理会触发同名冲突
    releaseCordisPluginServices(id);
    try {
      await runInPluginScope(id, async () => {
        await loader.update(loaderId, { config });
        await loader.await();
      });
    } catch (error) {
      // info 热更失败：清理可能残留的半注册贡献，保持宿主聚合口一致
      releaseCordisPluginServices(id);
      throw toError(error);
    }
  });
}

/**
 * 订阅插件错误（返回取消订阅函数）
 *
 * @param listener 错误监听器
 * @returns 取消订阅函数
 */
export function onPluginError(listener: (event: CordisPluginErrorEvent) => void): () => void {
  runtimeState.errorSubscribers.add(listener);
  return () => {
    runtimeState.errorSubscribers.delete(listener);
  };
}

/**
 * 广播插件错误事件给全部订阅者（单个订阅者抛错不影响其余）
 *
 * @param event 错误事件
 */
function emitPluginError(event: CordisPluginErrorEvent): void {
  for (const listener of runtimeState.errorSubscribers) {
    try {
      listener(event);
    } catch (listenerError) {
      aiLogger.warn(`[cordis] error listener threw: ${toError(listenerError).message}`);
    }
  }
}

/**
 * 判断模块地址是否为绝对 file URL 或绝对路径（便于上层区分内置 specifier）
 *
 * @param modulePath 模块地址
 * @returns 是否为本地绝对模块
 */
export function isLocalModulePath(modulePath: string): boolean {
  if (modulePath.startsWith('file://')) {
    return true;
  }
  return path.isAbsolute(modulePath);
}
