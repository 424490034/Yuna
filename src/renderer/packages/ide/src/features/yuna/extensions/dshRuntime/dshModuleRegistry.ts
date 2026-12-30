/**
 * dshModuleRegistry — DSH 客户端 bundle 的模块壳（渲染层）。
 *
 * 保持一致官方 __DSH_BOOT__ 模块图语义（块2）：宿主先收全模块图，再统一求值——
 * `window.__ModuleLoader__.load({id, factory})` 仅注册 factory（不立即求值），
 * 调用方在 bundle 源码求值完毕后调用 `evaluateDshModuleGraph()` 统一求值。
 * 图内 require 解析顺序：宿主共享依赖 → 图内已求值模块 → 图内待求值模块
 * （按需递归求值，循环依赖按 CJS 语义返回未完成引用）。这使插件 bundle
 * 可以 require 其他模块（官方 client 模块、其他插件模块）而不受注册顺序约束。
 *
 * 口径：
 *   - 安装幂等：已有 __ModuleLoader__ 时不覆盖
 *   - require 未知名抛错（插件侧以 try/catch 降级，例如可选 primitives）
 *   - dsh.client.inject 声明的 dsh-client-* 模块当前版本 bundle 零消费，注册空模块占位
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import { jsx, jsxs, Fragment } from 'react/jsx-runtime';
import * as zodModule from 'zod';
import * as tanstackReactVirtual from '@tanstack/react-virtual';

import { dshPrimitivesModule } from './dshPrimitives';
import * as dshClientStoreModule from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import { dshGatewayClientModule } from './dshGatewayClient';
import * as dshUiSlotsModule from './dshUiSlotsBridge';

/** cordis 共享符号键（与官方 Context/Service 静态键一一对应） */
type CordisSymbolKey =
  | 'shadow'
  | 'caller'
  | 'receiver'
  | 'original'
  | 'decorator'
  | 'initHooks'
  | 'checkProto'
  | 'root'
  | 'effect'
  | 'filter'
  | 'isolate'
  | 'intercept'
  | 'init'
  | 'check'
  | 'invoke'
  | 'metadata'
  | 'extend'
  | 'tracker'
  | 'mergeIntercept'
  | 'resolveIntercept';

/** 取用 cordis 共享符号（按全局键保证跨模块副本同口径） */
function cordisSymbol(key: CordisSymbolKey): symbol {
  return Symbol.for(`cordis.${key}`);
}

/** cordis filter 符号（类方法键） */
const symbolCordisFilter = cordisSymbol('filter');

/** cordis Service 最小等价基类（构造即向 ctx.reflect.provide 登记服务） */
class DshCordisService {
  /** 所属上下文 */
  ctx: Record<string, unknown>;

  /** 服务名 */
  name: string | undefined;

  static init = cordisSymbol('init');
  static check = cordisSymbol('check');
  static invoke = cordisSymbol('invoke');
  static metadata = cordisSymbol('metadata');
  static extend = cordisSymbol('extend');
  static tracker = cordisSymbol('tracker');
  static mergeIntercept = cordisSymbol('mergeIntercept');
  static resolveIntercept = cordisSymbol('resolveIntercept');

  /**
   * @param ctx 插件上下文
   * @param name 服务名（缺省取静态 provide）
   */
  constructor(ctx: Record<string, unknown>, name?: string) {
    this.ctx = ctx;
    this.name = name ?? (this.constructor as { provide?: string }).provide;
    const reflect = ctx?.reflect as
      | { provide?: (serviceName: unknown, service: unknown, check?: unknown) => void }
      | undefined;
    const self = this as unknown as Record<string | symbol, unknown>;
    self[cordisSymbol('tracker')] = { associate: this.name, property: 'ctx' };
    reflect?.provide?.(this.name, this, self[DshCordisService.check]);
  }

  /** 过滤归属隔离域（最小面） */
  [symbolCordisFilter](_ctx: unknown): boolean {
    return true;
  }
}

/** 官方客户端命令服务基类：承接新 UI 命令运行时的继承、注册表与卸载语义 */
class DshClientCommandsUi extends DshCordisService {
  /** 客户端命令表 */
  protected readonly contributions = new Map<string, { name: string }>();

  /** Host 命令装饰表 */
  protected readonly decorations = new Map<string, { name: string }>();

  /** @param ctx 客户端插件上下文 */
  constructor(ctx: Record<string, unknown>) {
    super(ctx, 'commandUi');
  }

  /** @param entry 命令贡献 */
  register(entry: { name: string }): () => void {
    return this.install(this.contributions, entry, 'contribution');
  }

  /** @param entry Host 命令装饰 */
  decorate(entry: { name: string }): () => void {
    return this.install(this.decorations, entry, 'decoration');
  }

  /**
   * @param entries 注册表
   * @param entry 待登记项
   * @param kind 登记类型
   * @returns 幂等注销函数
   */
  private install(entries: Map<string, { name: string }>, entry: { name: string }, kind: 'contribution' | 'decoration'): () => void {
    const effect = this.ctx.effect as ((body: () => unknown, label?: string) => () => void) | undefined;
    if (typeof effect !== 'function') {
      throw new Error('commandUi: effect service unavailable');
    }
    const dispose = effect(() => {
      if (entries.has(entry.name)) {
        throw new Error(`ui-commands: duplicate ${kind} for /${entry.name}`);
      }
      entries.set(entry.name, entry);
      return () => {
        entries.delete(entry.name);
      };
    }, kind === 'contribution' ? 'command.register()' : 'command.decorate()');
    return () => {
      dispose();
    };
  }
}

/** cordis Context 最小占位类（仅承接 instanceof 与最小服务面） */
class DshCordisContext {
  /** 根上下文符号 */
  static root = cordisSymbol('root');
  /** 副作用符号 */
  static effect = cordisSymbol('effect');
  /** 事件过滤符号 */
  static filter = cordisSymbol('filter');
  /** 隔离域映射符号 */
  static isolate = cordisSymbol('isolate');
  /** 拦截映射符号 */
  static intercept = cordisSymbol('intercept');

  /** 上下文识别符号键 */
  static is = Symbol.for('cordis.is');

  /** 插件上下文 */
  [key: string | symbol]: unknown;

  /** 构造最小上下文 */
  constructor() {
    (this as Record<symbol, unknown>)[cordisSymbol('isolate')] = Object.create(null);
    (this as Record<symbol, unknown>)[cordisSymbol('intercept')] = Object.create(null);
  }

  /** 判断是否 cordis 上下文 */
  static isContext(value: unknown): boolean {
    return Boolean((value as Record<symbol, unknown> | null | undefined)?.[DshCordisContext.is]);
  }

  /** 创建扩展上下文（最小实现：复制自有属性） */
  extend(props: Record<string, unknown>): DshCordisContext {
    return Object.assign(Object.create(Object.getPrototypeOf(this) as object), this, props);
  }

  /** 提供最小服务面 */
  provide(name: string, value: unknown): void {
    (this as Record<string, unknown>)[name] = value;
  }

  /** 过滤最小面 */
  [symbolCordisFilter](_ctx: unknown): boolean {
    return true;
  }
}

/** 打上 cordis 上下文识别标记（官方 Context.is 判定） */
(DshCordisContext.prototype as Record<symbol, unknown>)[DshCordisContext.is] = true;

/** DSH bundle 的 load 参数形态 */
interface DshModuleLoadSpec {
  /** 模块 id（bundle 自报；chunk 注册时为所属包 id） */
  id: string;
  /** 包内 chunk 文件名（官方 `client.<name>.js`；缺省为入口注册） */
  chunk?: string;
  /** chunk 依赖的兄弟 chunk（官方 deps：`./client.<name>.js` 相对形态） */
  deps?: string[];
  /** CJS 风格工厂：返回模块导出 */
  factory: (require: (moduleId: string) => unknown) => unknown;
  /** 延迟元数据工厂（官方 meta：stylesheets 等，求值不触发） */
  meta?: () => {
    /** 样式表（路径 → text() 延迟产出；官方 ClientModuleMeta.stylesheets 形态） */
    stylesheets?: Record<string, { text: (context: { asset: (reference: string) => string }) => string }>;
  };
  /** 官方 provides：条目注册同时向模块表提供额外模块 id（仅立即阶段条目的入口注册可用） */
  provides?: Record<string, (require: (moduleId: string) => unknown) => unknown>;
}

/** CLIENT_CHUNK_FILE：包内 chunk 文件名正则 */
const CLIENT_CHUNK_FILE = /^client\.[A-Za-z0-9][A-Za-z0-9._-]*\.js$/;

/** chunk 注册键（官方 chunkId：`<ownerId>/<fileName>`） */
function chunkIdOf(ownerId: string, fileName: string): string {
  return `${ownerId}/${fileName}`;
}

/**
 * 归一 chunk deps 描述（官方 chunkFilesOf：`./client.<name>.js` → 文件名）
 *
 * @param specifiers deps 原始描述
 * @param subject 诊断前缀（注册键）
 * @returns chunk 文件名清单
 */
function chunkFilesOf(specifiers: readonly string[], subject: string): string[] {
  return specifiers.map((specifier) => {
    const fileName = specifier.slice(2);
    if (!specifier.startsWith('./') || !CLIENT_CHUNK_FILE.test(fileName)) {
      throw new Error(`invalid chunk dependency ${JSON.stringify(specifier)} of "${subject}"`);
    }
    return fileName;
  });
}

/** DSH 模块壳形态（window.__ModuleLoader__） */
interface DshModuleLoader {
  /** 注册一个插件客户端模块（官方图语义：仅注册不立即求值） */
  load: (spec: DshModuleLoadSpec) => void;
}

/** declare window 扩展 */
declare global {
  interface Window {
    /** DSH 客户端模块壳（bundle 求值前必须存在） */
    __ModuleLoader__?: DshModuleLoader;
    /** 渲染层诊断全局（dsh bundle 注册状态实机排查用） */
    __yunaPluginClientDebug?: {
      /** dsh 模块注册表（id → 导出） */
      dshModules: Map<string, unknown>;
      /** dsh 激活记录（插件 id → 最近一次激活结果） */
      activations?: Map<string, { ok: boolean; error?: string; registeredSlots: string[] }>;
    };
  }
}

/** 已求值的插件客户端模块（id → 导出；求值期间预置部分导出 holder 作循环依赖引用） */
const dshModules = new Map<string, unknown>();

/** 已求值/待求值模块的归属包 id（注册键 → ownerId；按插件回收用） */
const moduleOwnerById = new Map<string, string>();

/** 占位共享模块的声明归属（包名 → 声明归属插件集合；回收时仅无归属或归属清空才移除） */
const placeholderOwnersByName = new Map<string, Set<string>>();

/** 匿名占位共享模块（未声明归属；回收其他插件时不误删） */
const anonymousPlaceholderNames = new Set<string>();

/** 待求值的模块图条目（注册键 → factory + 所属包 id + meta） */
interface PendingFactoryEntry {
  /** CJS 风格工厂 */
  factory: DshModuleLoadSpec['factory'];
  /** 所属包 id（chunk 键为 `<ownerId>/<fileName>`；入口注册与 ownerId 同名） */
  ownerId: string;
  /** 延迟元数据工厂（stylesheets；求值不触发，样式收集时调用） */
  meta?: DshModuleLoadSpec['meta'];
}

/** 待求值的模块图（注册键 → 条目，注册顺序保持） */
const pendingFactories = new Map<string, PendingFactoryEntry>();

/** 由条目注册提供的模块（provided id → 提供方条目；官方 provided 表同构，按需求值） */
const providedFactories = new Map<string, PendingFactoryEntry>();

/** 已求值模块的延迟元数据（注册键 → meta 工厂；样式收集面） */
const moduleMetaFactories = new Map<string, NonNullable<DshModuleLoadSpec['meta']>>();

/** 模块归属元信息（图行字段来源：inject/external/immediately/isolation/入口地址） */
export interface DshModuleOwnerMeta {
  /** 插件贡献键（回收归属判定用） */
  pluginId?: string;
  /** 插件包名（按模块 id 查找归属用） */
  packageName?: string;
  /** dsh.client.inject 包名依赖边 */
  inject: string[];
  /** dsh.client.external 精确模块表请求 */
  external: string[];
  /** dsh.client.immediately 一阶段预取标记 */
  immediately: boolean;
  /** dsh.client.isolation 隔离域 */
  isolation?: 'script' | 'style' | 'scriptandstyle';
  /** 客户端入口源码地址（图行 url/rev 来源） */
  entryUrl?: string;
  /** 插件安装目录（combo 批次构造用） */
  installDir?: string;
  /** nodeServer API 基址（combo 批次构造用） */
  baseUrl?: string;
}

/** 归属键 → 元信息（插件激活时登记、回收时清理） */
const ownerMetaByKey = new Map<string, DshModuleOwnerMeta>();

/**
 * 登记模块归属元信息（插件激活前调用；重复登记覆盖）
 *
 * @param ownerKey 归属键（插件贡献键）
 * @param meta 元信息
 */
export function recordDshModuleOwnerMeta(ownerKey: string, meta: DshModuleOwnerMeta): void {
  const key = ownerKey.trim();
  if (!key) {
    return;
  }
  /** 归一后的字符串数组（去空去重） */
  const normalizeList = (values: readonly string[] | undefined): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of values ?? []) {
      if (typeof raw !== 'string') {
        continue;
      }
      const value = raw.trim();
      if (!value || seen.has(value)) {
        continue;
      }
      seen.add(value);
      out.push(value);
    }
    return out;
  };
  const packageName = typeof meta.packageName === 'string' && meta.packageName.trim() ? meta.packageName.trim() : undefined;
  ownerMetaByKey.set(key, {
    ...(meta.pluginId ? { pluginId: meta.pluginId.trim() } : {}),
    ...(packageName ? { packageName } : {}),
    inject: normalizeList(meta.inject),
    external: normalizeList(meta.external),
    immediately: meta.immediately === true,
    ...(meta.isolation ? { isolation: meta.isolation } : {}),
    ...(meta.entryUrl ? { entryUrl: meta.entryUrl } : {}),
    ...(meta.installDir ? { installDir: meta.installDir } : {}),
    ...(meta.baseUrl ? { baseUrl: meta.baseUrl } : {}),
  });
}

/**
 * 按模块 id 查找归属元信息（直接键、包名与插件名末段三种形态匹配）
 *
 * @param moduleId 模块 id（包名）
 * @returns 归属元信息；未登记为 undefined
 */
export function readDshModuleOwnerMeta(moduleId: string): DshModuleOwnerMeta | undefined {
  const id = moduleId.trim();
  if (!id) {
    return undefined;
  }
  const direct = ownerMetaByKey.get(id);
  if (direct) {
    return direct;
  }
  /** 包名末段（去 scope 后的包名主体） */
  const baseName = (value: string): string => {
    const slash = value.lastIndexOf('/');
    return slash >= 0 ? value.slice(slash + 1) : value;
  };
  for (const [key, meta] of ownerMetaByKey) {
    if (meta.packageName === id) {
      return meta;
    }
    if (key === id) {
      return meta;
    }
    if (meta.pluginId && baseName(meta.pluginId) === id) {
      return meta;
    }
    if (meta.packageName && baseName(meta.packageName) === id) {
      return meta;
    }
  }
  return undefined;
}

/** 宿主共享依赖 require 表（声明面固定 + 插件 inject 占位运行期扩充） */
const sharedModules: Record<string, unknown> = {
  react: React,
  'react/jsx-runtime': { jsx, jsxs, Fragment },
  'react-dom': ReactDOM,
  'react-dom/client': ReactDOMClient,
  // info 平台种子模块：dsh-pet 可选依赖（缺失仅丢图标），此处提供等价实现
  '@deepseek-ai/dsh-client-ui-primitives': dshPrimitivesModule,
  // info 官方快照 store 引擎的宿主等价实现（官方包不在渲染层依赖树；
  //      发现页等 client bundle 经模块图 require，契约面见 dshClientStoreBridge）
  '@deepseek-ai/dsh-client-store': dshClientStoreModule,
  // info 桌面控制客户端 bundle 的校验器依赖（与官方同主版本 4.x）
  zod: zodModule,
  // info 官方 chat 客户端虚拟列表依赖（宿主已安装同主版本 3.x，直接复用真实实现）
  '@tanstack/react-virtual': tanstackReactVirtual,
  // info 官方 client runtime 的宿主等价实现：dsh 插件 client bundle 经
  //      `<runtime>/client` 子路径消费 createSnapshotStore 等引擎面（实机 dsh-at-file
  //      激活实证；空占位会让 import_client.createSnapshotStore 抛 not a function）
  '@deepseek-ai/dsh-client-runtime': dshClientStoreModule,
  // info 官方 gateway 客户端流协议面（RemoteSnapshotStream / RemoteStreamCarrierError 等）
  '@deepseek-ai/dsh-api-gateway': dshGatewayClientModule,
  // info 以下模块在当前版本 dsh bundle 中声明但零消费，占位防宿主校验报错
  '@deepseek-ai/dsh-client-ui-settings': {},
  '@deepseek-ai/dsh-client-ui-slots': dshUiSlotsModule,
  '@deepseek-ai/dsh-client-ui-settings-plugins': {},
  // info 官方 locale 模块面：本机已安装插件的 client bundle 仅以类型导入消费该模块，
  //      运行期文案一律经 ctx.locale 取服务；此处空占位只承接 require 声明面。
  //      若后续插件改为运行期消费该模块导出，需在此桥接宿主 locale 服务
  '@deepseek-ai/dsh-client-locale': {},
  '@deepseek-ai/dsh-client-connection': {},
  // info 官方 cordis 最小等价面：多数 client bundle 的类导出 `extends Service` 需要 Service 构造登记
  //      服务，少数 bundle 消费 Context（instanceof/滤镜符号）；完整 cordis 不进入渲染层依赖树
  '@deepseek-ai/cordis': {
    Service: DshCordisService,
    Context: DshCordisContext,
  },
  // info 新版命令 UI 运行时实际继承该基类（旧版仅类型导入），不能再用空占位遮蔽
  '@deepseek-ai/dsh-client-commands': {
    CommandUi: DshClientCommandsUi,
  },
};

/** CJS 风格 require：共享依赖 → 图内模块（按需递归求值，循环依赖返回未完成引用） */
const dshRequire = (moduleId: string): unknown => {
  if (Object.prototype.hasOwnProperty.call(sharedModules, moduleId)) {
    return sharedModules[moduleId];
  }
  // info 官方 external 允许 <pkg>/client 子路径请求（U7）：共享表按裸名登记时子路径归一重查
  if (moduleId.endsWith('/client')) {
    const bare = moduleId.slice(0, -'/client'.length);
    if (Object.prototype.hasOwnProperty.call(sharedModules, bare)) {
      return sharedModules[bare];
    }
  }
  if (dshModules.has(moduleId)) {
    return dshModules.get(moduleId);
  }
  const pending = pendingFactories.get(moduleId);
  if (pending) {
    evaluateModule(moduleId, pending);
    return dshModules.get(moduleId);
  }
  const provided = providedFactories.get(moduleId);
  if (provided) {
    evaluateModule(moduleId, provided);
    return dshModules.get(moduleId);
  }
  throw new Error(`dsh-module-not-found: ${moduleId}`);
};

/**
 * 构造绑定所属包的 require（官方 makeRequire 语义，U6 全套 chunk + U-assets 面）：
 * `./client.<name>.js` 相对请求解析到所属包的 chunk 注册键；`require.asset`
 * 把包内资产引用翻译成宿主资产分发 URL（官方 resolveAsset 同构）
 *
 * @param ownerId 工厂所属包 id（chunk 归属）
 * @returns CJS 风格 require（附 asset）
 */
function makeDshRequire(ownerId: string): ((moduleId: string) => unknown) & {
  /** 包资产引用解析（官方 require.asset：引用 → 可加载 URL） */
  asset: (reference: string) => string;
  /** 包内异步 chunk 加载（官方 require.async：>=0.2.1-rc.5 包面） */
  async: (request: unknown) => Promise<unknown>;
} {
  const requireFn = (moduleId: string): unknown => {
    // info 官方 requireChunk：`./` 前缀 + 合法 chunk 文件名 → 包内 chunk 注册键
    if (moduleId.startsWith('./')) {
      const fileName = moduleId.slice(2);
      if (CLIENT_CHUNK_FILE.test(fileName)) {
        const chunkKey = chunkIdOf(ownerId, fileName);
        if (dshModules.has(chunkKey)) {
          return dshModules.get(chunkKey);
        }
        const chunkFactory = pendingFactories.get(chunkKey);
        if (chunkFactory) {
          evaluateModule(chunkKey, chunkFactory);
          return dshModules.get(chunkKey);
        }
        throw new Error(`"${ownerId}" required chunk ${fileName} before it was registered`);
      }
    }
    return dshRequire(moduleId);
  };
  requireFn.asset = (reference: string): string => resolveDshAssetReference(ownerId, reference);
  // info 官方 require.async（包内异步 chunk）：与同步 chunk 同一解析口径包成 Promise。
  //      chunk 工厂在 bundle 求值期已登记、图求值期已求值，正常路径立即 resolve；
  //      未登记的 chunk 按官方语义显式失败（可见可查，不静默悬挂）
  requireFn.async = (request: unknown): Promise<unknown> => {
    if (typeof request !== 'string' || request.trim().length === 0) {
      return Promise.reject(new Error('dsh-require-async-invalid'));
    }
    try {
      return Promise.resolve(requireFn(request));
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  };
  return requireFn;
}

/** 包资产解析上下文（ownerId → installDir；激活链注入） */
const assetContextByOwner = new Map<string, { installDir: string; baseUrl: string }>();

/**
 * 注入包资产解析上下文（激活链在求值前调用；重复注入覆盖）
 *
 * @param ownerId 包 id（贡献键）
 * @param context 安装目录与 nodeServer API 基址
 */
export function setDshAssetContext(
  ownerId: string,
  context: { installDir: string; baseUrl: string },
): void {
  assetContextByOwner.set(ownerId.trim(), { ...context });
}

/**
 * 清空资产解析上下文（测试用）
 */
export function resetDshAssetContextsForTest(): void {
  assetContextByOwner.clear();
}

/**
 * 解析包资产引用为宿主分发 URL（官方 resolveAsset 同构，U-assets）
 *
 * 官方引用形态 `plugins/<pkg>/assets/<path>`；宿主接受任意包内相对路径引用，
 * 经 assetContext 回查 installDir 后拼 nodeServer 查询 URL。无上下文（未注入
 * 或非包资产引用如 http 绝对地址）时恒等返回——保持可选资产的无害降级。
 *
 * @param ownerId 包 id
 * @param reference 资产引用（包内相对路径或绝对 URL）
 * @returns 可加载 URL
 */
function resolveDshAssetReference(ownerId: string, reference: string): string {
  if (typeof reference !== 'string' || reference.trim().length === 0) {
    return reference;
  }
  // info 绝对 URL/数据引用不经宿主分发（官方 resolveAsset 默认直返同语义）
  if (/^(?:[a-zA-Z][a-zA-Z\d+.-]*:|\/\/|\/)/.test(reference.trim())) {
    return reference;
  }
  const ownerTail = ownerId.slice(Math.max(ownerId.lastIndexOf('/'), ownerId.lastIndexOf(':')) + 1);
  const context =
    assetContextByOwner.get(ownerId)
    ?? assetContextByOwner.get(ownerTail)
    ?? [...assetContextByOwner.entries()].find(([key]) =>
      ownerId.endsWith(`/${key}`) || ownerId.endsWith(`-${key}`),
    )?.[1];
  if (!context) {
    // info 无上下文回退恒等返回：资产解析是可选能力，缺注入不阻断求值
    return reference;
  }
  let assetPath = reference.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const segments = assetPath.split('/').filter(Boolean);
  if (segments[0] === 'plugins') {
    const packageSegmentCount = segments[1]?.startsWith('@') ? 2 : 1;
    const packageRelative = segments.slice(1 + packageSegmentCount);
    if (packageRelative.length > 0) {
      assetPath = packageRelative.join('/');
    }
  }
  const query = new URLSearchParams({ installDir: context.installDir, path: assetPath });
  return `${context.baseUrl.replace(/\/+$/, '')}/ide/plugin/asset?${query.toString()}`;
}

/** 求值单个模块（CJS 循环依赖语义：求值前预置部分导出 holder，进行中的 require 返回同一引用） */
function evaluateModule(id: string, entry: PendingFactoryEntry): void {
  if (dshModules.has(id)) {
    return;
  }
  // info 预置部分导出 holder：循环依赖时对端 require 拿到同一引用（求值完成后填充）
  const holder: Record<string, unknown> = {};
  dshModules.set(id, holder);
  try {
    // info 工厂 require 绑定所属包 id（非注册键）：chunk 内 `./` 请求同样归到包面
    const exports = entry.factory(makeDshRequire(entry.ownerId));
    if (exports !== null && typeof exports === 'object') {
      Object.assign(holder, exports);
    } else if (exports !== undefined) {
      holder.default = exports;
    }
    // info 延迟元数据登记（stylesheets 收集面；求值不触发 meta 本体）
    if (entry.meta) {
      moduleMetaFactories.set(id, entry.meta);
    }
  } catch (error) {
    // info 求值失败：撤回 holder（激活层差集自然跳过该模块），错误上抛给图求值统计
    dshModules.delete(id);
    throw error;
  }
}

/** 图变化监听（pluginEvents 流等宿主观察者） */
type DshModuleGraphListener = () => void;

/** 图变化监听表 */
const graphListeners = new Set<DshModuleGraphListener>();

/**
 * 订阅模块图变化（注册新 factory、统一求值结束、测试重置时触发）
 *
 * @param listener 监听回调
 * @returns 退订函数
 */
export function onDshModuleGraphChanged(listener: DshModuleGraphListener): () => void {
  graphListeners.add(listener);
  return () => {
    graphListeners.delete(listener);
  };
}

/** 通知一次图变化（同步扇出；观察者抛错不阻断其余监听） */
function notifyGraphChanged(): void {
  for (const listener of [...graphListeners]) {
    try {
      listener();
    } catch (error) {
      console.warn('[dsh-modules] 图变化监听抛错', error);
    }
  }
}

/**
 * 安装 DSH 模块壳（幂等；bundle 求值前调用）
 */
export function installDshModuleLoader(): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (window.__ModuleLoader__) {
    return;
  }
  // info 诊断全局：实机 CDP 排查 dsh bundle 注册状态用（不影响业务逻辑）
  window.__yunaPluginClientDebug = { dshModules };
  window.__ModuleLoader__ = {
    load: (spec) => {
      const id = typeof spec?.id === 'string' ? spec.id.trim() : '';
      if (!id || typeof spec.factory !== 'function') {
        // info 非法 load 调用直接抛错：插件缺陷应显式暴露而非静默吞掉
        throw new Error('dsh-module-load-invalid');
      }
      // info 官方 chunk 注册语义（U6 全套）：chunk 键 = <ownerId>/<fileName>；
      //      deps 必须是合法 chunk 相对描述，先于注册校验（官方同序）
      const meta = typeof spec.meta === 'function' ? spec.meta : undefined;
      if (spec.chunk !== undefined) {
        if (typeof spec.chunk !== 'string' || !CLIENT_CHUNK_FILE.test(spec.chunk)) {
          throw new Error(`invalid package-local chunk ${JSON.stringify(spec.chunk)}`);
        }
        if (Array.isArray(spec.deps)) {
          chunkFilesOf(spec.deps.map(String), chunkIdOf(id, spec.chunk));
        }
        if (spec.provides !== undefined) {
          throw new Error(`client-modules: chunk "${spec.chunk}" of "${id}" cannot provide module ids`);
        }
        const chunkKey = chunkIdOf(id, spec.chunk);
        pendingFactories.set(chunkKey, { factory: spec.factory, ownerId: id, ...(meta ? { meta } : {}) });
        moduleOwnerById.set(chunkKey, id);
      } else {
        if (spec.provides !== undefined) {
          if (typeof spec.provides !== 'object' || spec.provides === null) {
            throw new Error(`client-modules: provides of "${id}" must be an object`);
          }
          for (const [providedId, factory] of Object.entries(spec.provides)) {
            if (typeof providedId !== 'string' || !providedId.trim()) {
              throw new Error(`client-modules: "${id}" cannot provide an empty module id`);
            }
            if (typeof factory !== 'function') {
              throw new Error(`client-modules: "${id}" cannot provide "${providedId}": the factory must be a function`);
            }
            if (providedFactories.has(providedId)) {
              throw new Error(
                `client-modules: "${id}" cannot provide "${providedId}": "${providedFactories.get(providedId)?.ownerId}" already provides it`,
              );
            }
            if (
              Object.prototype.hasOwnProperty.call(sharedModules, providedId)
              || pendingFactories.has(providedId)
              || dshModules.has(providedId)
            ) {
              throw new Error(
                `client-modules: "${id}" cannot provide "${providedId}": that id already names a registered module or a host module`,
              );
            }
            providedFactories.set(providedId, { factory, ownerId: id });
            moduleOwnerById.set(providedId, id);
          }
        }
        pendingFactories.set(id, { factory: spec.factory, ownerId: id, ...(meta ? { meta } : {}) });
        moduleOwnerById.set(id, id);
      }
      notifyGraphChanged();
    },
  };
}

/**
 * 按插件声明注册官方 client 模块占位（U7：dsh.client.inject/external 消费）
 *
 * 官方契约：dsh.client.inject 是包名依赖边（informational package-name dependencies），
 * external 是精确模块表请求（可含 <pkg>/client 子路径）。宿主按声明把官方模块排入
 * 共享依赖表：已有宿主等价实现的直取（primitives/store），其余注册空占位——bundle
 * 的 require 不再因「声明的官方模块」抛 dsh-module-not-found（未声明的仍抛，保持诊断面）。
 *
 * @param packageNames 包名清单（裸名或 <pkg>/client 子路径）
 */
export function registerDshPlaceholderModules(
  packageNames: readonly string[],
  ownerKey?: string,
): void {
  const owner = typeof ownerKey === 'string' && ownerKey.trim() ? ownerKey.trim() : undefined;
  for (const raw of packageNames) {
    if (typeof raw !== 'string') {
      continue;
    }
    // info 裸名与 <pkg>/client 子路径两种形态都归一到裸名键
    const name = raw.trim().replace(/\/client$/, '');
    if (!name) {
      continue;
    }
    const existingOwners = placeholderOwnersByName.get(name);
    if (sharedModules[name] !== undefined) {
      // info 已有宿主等价实现不登记归属；已登记占位则补充声明归属供回收判定
      if (existingOwners && owner) {
        existingOwners.add(owner);
      }
      if (existingOwners && !owner) {
        // info 匿名声明补充：保留占位不被具名归属回收误删
        anonymousPlaceholderNames.add(name);
      }
      continue;
    }
    sharedModules[name] = {};
    if (owner) {
      placeholderOwnersByName.set(name, new Set([owner]));
    } else {
      anonymousPlaceholderNames.add(name);
    }
  }
}

/**
 * 按归属包回收已求值/待求值模块与占位共享模块（插件卸载、升级、工作区切换时释放）
 *
 * @param owners 归属包 id 集合（单个或数组）
 * @returns 被回收的模块键数量
 */
export function evictDshModulesByOwners(owners: string | readonly string[]): number {
  const ownerList = (typeof owners === 'string' ? [owners] : [...owners])
    .map((owner) => owner.trim())
    .filter((owner) => owner.length > 0);
  if (ownerList.length === 0) {
    return 0;
  }
  const ownerSet = new Set(ownerList);
  let removed = 0;
  let changed = false;
  // info 占位归属清理先处理：若该包名仍有非匿名占位归属则保留共享壳
  for (const [name, owners] of [...placeholderOwnersByName.entries()]) {
    for (const owner of ownerList) {
      owners.delete(owner);
    }
    if (owners.size === 0 && !anonymousPlaceholderNames.has(name)) {
      placeholderOwnersByName.delete(name);
      delete sharedModules[name];
      changed = true;
    }
  }
  for (const [id, ownerId] of [...moduleOwnerById.entries()]) {
    if (!ownerSet.has(ownerId)) {
      continue;
    }
    if (dshModules.delete(id)) {
      removed += 1;
      changed = true;
    }
    if (pendingFactories.delete(id)) {
      changed = true;
    }
    if (providedFactories.delete(id)) {
      changed = true;
    }
    moduleMetaFactories.delete(id);
    moduleOwnerById.delete(id);
  }
  // info 归属包已注销时同步清理资产解析上下文与归属元信息（图行不再残留）
  for (const owner of ownerList) {
    assetContextByOwner.delete(owner);
  }
  for (const [key, meta] of [...ownerMetaByKey.entries()]) {
    if (
      ownerSet.has(key) ||
      (meta.pluginId !== undefined && ownerSet.has(meta.pluginId)) ||
      (meta.packageName !== undefined && ownerSet.has(meta.packageName))
    ) {
      ownerMetaByKey.delete(key);
    }
  }
  if (changed) {
    notifyGraphChanged();
  }
  return removed;
}

/**
 * 统一求值当前模块图（官方 __DSH_BOOT__ 语义：图收齐后按注册序求值）
 *
 * 幂等：已求值模块不重跑；求值失败的模块不登记导出（激活层差集判定自然跳过）。
 *
 * @returns 求值失败的模块（id + 原因），失败不阻断其余模块
 */
export function evaluateDshModuleGraph(): Array<{ id: string; reason: string }> {
  const failures: Array<{ id: string; reason: string }> = [];
  /** 本次实际求值的模块数（无变化时不广播图变更，避免订阅方反复触发求值循环）。 */
  let evaluated = 0;
  for (const [id, entry] of [...pendingFactories.entries()]) {
    pendingFactories.delete(id);
    evaluated += 1;
    try {
      evaluateModule(id, entry);
    } catch (error) {
      // info 单模块失败不阻断其余模块（缺依赖等插件缺陷，激活层按差集跳过）
      failures.push({ id, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  if (evaluated > 0) notifyGraphChanged();
  return failures;
}

/**
 * 读取已求值的 dsh 插件模块导出
 *
 * @param id bundle 自报的模块 id
 * @returns 模块导出；未求值为 undefined
 */
export function getDshPluginModule(id: string): unknown {
  return dshModules.get(id.trim());
}

/**
 * 列出全部已求值的 dsh 插件模块 id（激活差集判定用）
 *
 * @returns 模块 id 列表（求值顺序）
 */
export function listDshPluginModuleIds(): string[] {
  return [...dshModules.keys()];
}

/**
 * 列出待求值的模块 id（注册顺序；诊断用）
 *
 * @returns 模块 id 列表
 */
export function listPendingDshModuleIds(): string[] {
  return [...pendingFactories.keys()];
}

/** 测试用：清空全部模块状态（window 壳保留，重装幂等） */
export function resetDshModulesForTest(): void {
  dshModules.clear();
  pendingFactories.clear();
  providedFactories.clear();
  moduleMetaFactories.clear();
  moduleOwnerById.clear();
  ownerMetaByKey.clear();
  // info 测试复位时移除占位共享模块（不保留宿主固定共享依赖）
  for (const name of placeholderOwnersByName.keys()) {
    delete sharedModules[name];
  }
  placeholderOwnersByName.clear();
  for (const name of anonymousPlaceholderNames) {
    delete sharedModules[name];
  }
  anonymousPlaceholderNames.clear();
  notifyGraphChanged();
}

/** 已求值模块的样式表条目（官方 DocumentStyles.collectStyles 消费面） */
export interface DshModuleStylesheet {
  /** 模块注册键（ownerId 同包面） */
  ownerId: string;
  /** 样式表路径（包内相对路径） */
  path: string;
  /** CSS 文本（meta.stylesheets[path].text() 产出） */
  css: string;
}

/**
 * 收集全部已求值模块的样式表（官方 DocumentStyles.collectStyles 等价）
 *
 * meta.stylesheets 的 text() 在此处才求值（官方同序：collect 而非求值期）；
 * 单条失败仅告警跳过，不阻断其余样式（官方 console.error 同语义）。
 *
 * @returns 样式表条目清单（按求值顺序）
 */
export function collectDshModuleStylesheets(): DshModuleStylesheet[] {
  const out: DshModuleStylesheet[] = [];
  for (const [id, metaFactory] of moduleMetaFactories) {
    let meta: { stylesheets?: Record<string, { text: (context: { asset: (reference: string) => string }) => string }> };
    try {
      meta = metaFactory();
    } catch (error) {
      console.warn(`[dsh-modules] ${JSON.stringify(id)} meta 求值失败，样式未安装`, error);
      continue;
    }
    const stylesheets = meta?.stylesheets;
    if (!stylesheets || typeof stylesheets !== 'object') {
      continue;
    }
    for (const [path, descriptor] of Object.entries(stylesheets)) {
      if (!descriptor || typeof descriptor.text !== 'function') {
        continue;
      }
      try {
        const css = descriptor.text({ asset: (reference: string) => reference });
        if (typeof css === 'string' && css.trim()) {
          out.push({ ownerId: id, path, css });
        }
      } catch (error) {
        console.warn(`[dsh-modules] ${JSON.stringify(path)} of ${JSON.stringify(id)} 样式产出失败，未安装`, error);
      }
    }
  }
  return out;
}
