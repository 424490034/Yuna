/**
 * cordisToolsHostBridge — 官方 ToolsService 与宿主工具注册表的兼容桥。
 *
 * 职责：
 *   1. 捕获官方 ToolsService 实例并包装其 register：保留官方作用域/effect/disposer 语义
 *   2. 官方完整定义直通官方注册；宿主简化定义归一为官方定义后注册并向上投影
 *   3. 把每次注册同步投影进宿主贡献表/执行表，随调用方 fiber 卸载自动回收
 *
 * 约束：不覆盖官方同名方法（get/getAll/setRoot/include/restrict/guard/execute 等），
 * 仅追加兼容语义，避免破坏 PTC/native root 等官方能力。
 */
import { aiLogger } from '../../../../../logger';
import { getScopedPluginId } from './cordisServiceHost';
import { projectCordisTool, normalizeCordisToolParameters, type CordisToolDefinitionLike } from './cordisToolsAdapter';
import { getSharedPluginState } from '../../sharedPluginState';

/** 宿主简化工具定义校验口径（与旧适配器一致） */
const TOOL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 官方工具兼容桥的跨 chunk 共享状态 */
const officialToolsBridgeState = getSharedPluginState('cordisToolsHostBridge.state', () => ({
  /** 已包装的官方服务实例（防止重复包装） */
  wrappedServices: new WeakSet<object>(),
  /** 已包装的 include 注册表（AgentToolRegistry 等） */
  wrappedRegistries: new WeakSet<object>(),
  /** 经官方工具面注册的工具名引用计数（宿主执行分流：官方工具走官方 execute） */
  officialRegisteredToolCounts: new Map<string, number>(),
  /** 同名工具的共享投影条目（跨作用域合法变体共用一条目录投影，引用计数回收） */
  sharedToolProjections: new Map<string, SharedToolProjection>(),
}));
const officialRegisteredToolCounts = officialToolsBridgeState.officialRegisteredToolCounts;

/** 同名工具的共享投影条目（跨作用域合法变体共用一条目录投影，引用计数回收） */
interface SharedToolProjection {
  /** 引用计数（含首个注册者） */
  refs: number;
  /** 目录投影撤销函数 */
  dispose: () => void;
}

/** 共享投影表（工具名 → 投影条目） */
const sharedToolProjections = officialToolsBridgeState.sharedToolProjections;

/**
 * 生成引用计数型撤销闭包（末位注销时才真正撤销目录投影）
 *
 * @param entry 共享投影条目
 * @param name 工具名（表键）
 * @returns 撤销函数
 */
function disposeSharedToolProjection(entry: SharedToolProjection, name: string): () => void {
  return (): void => {
    entry.refs -= 1;
    if (entry.refs <= 0 && sharedToolProjections.get(name) === entry) {
      sharedToolProjections.delete(name);
      entry.dispose();
    }
  };
}

/**
 * 共享投影一次工具注册：已有同名投影时仅累加引用；否则新建投影并占位
 *
 * 官方同作用域同名注册已在官方层 fail-loud，能走到投影的同名注册必然是
 * 跨作用域合法变体（官方 per-agent 语义）；目录投影按名共享，首个定义占据
 * 目录槽位，官方执行分发仍按 agent 作用域解析具体变体。
 *
 * @param name 工具名
 * @param projection 投影载荷（归属/描述/schema/定义）
 * @returns 引用计数型撤销函数
 */
function shareToolProjection(
  name: string,
  projection: {
    pluginId: string;
    description: string;
    inputSchema: Record<string, unknown>;
    definition: CordisToolDefinitionLike;
  },
): () => void {
  const existing = sharedToolProjections.get(name);
  if (existing) {
    existing.refs += 1;
    return disposeSharedToolProjection(existing, name);
  }
  const dispose = projectCordisTool({ name, ...projection });
  const entry: SharedToolProjection = { refs: 1, dispose };
  sharedToolProjections.set(name, entry);
  return disposeSharedToolProjection(entry, name);
}

/** 调用方上下文最小结构契约 */
interface CallerContextLike {
  fiber?: {
    name?: unknown;
    entry?: { id?: unknown; options?: { id?: unknown } };
  };
  effect?: (callback: () => () => void, label?: string) => unknown;
}

/**
 * 判定值是否为普通记录
 *
 * @param value 待判定值
 * @returns 是否为非数组对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 判定是否为官方完整工具定义（声明了 output.render）
 *
 * @param definition 工具定义
 * @returns 是否为官方完整定义
 */
function isOfficialToolDefinition(definition: Record<string, unknown>): boolean {
  return isRecord(definition.output) && typeof definition.output.render === 'function';
}

/**
 * 把任意值转换为无损 JSON 值（移除 undefined/函数/符号/循环引用）
 *
 * @param value 原始值
 * @param seen 当前递归路径已访问对象
 * @returns 无损 JSON 值；无法表示时返回 undefined
 */
function toLosslessJson(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'object') {
    return undefined;
  }
  if (seen.has(value)) {
    return undefined;
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => {
        const cloned = toLosslessJson(item, seen);
        return cloned === undefined ? null : cloned;
      });
    }
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const cloned = toLosslessJson(item, seen);
      if (cloned !== undefined) {
        result[key] = cloned;
      }
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

/** 官方 JSON Schema 支持的标量类型 */
const OFFICIAL_SCALAR_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null']);

/** 官方 JSON Schema 支持的容器类型 */
const OFFICIAL_CONTAINER_TYPES = new Set(['object', 'array']);

/** 官方 JSON Schema 支持的注解关键字 */
const OFFICIAL_ANNOTATION_KEYS = ['description', 'title', 'default', 'examples'] as const;

/**
 * 提取官方 JSON Schema 允许的注解字段
 *
 * @param node 原始 schema 节点
 * @returns 仅含合法注解的字段对象
 */
function pickOfficialAnnotations(node: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of OFFICIAL_ANNOTATION_KEYS) {
    if (!Object.hasOwn(node, key)) continue;
    const value = node[key];
    if ((key === 'description' || key === 'title') && typeof value !== 'string') continue;
    const cloned = toLosslessJson(value);
    if (cloned === undefined) continue;
    result[key] = cloned;
  }
  return result;
}

/**
 * 判定标量值是否匹配官方 schema 类型
 *
 * @param type schema 标量类型
 * @param value 待判定值
 * @returns 是否匹配
 */
function scalarMatchesOfficialType(type: string, value: unknown): boolean {
  if (type === 'null') return value === null;
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  return typeof value === type;
}

/**
 * 归一单个节点到官方 JSON Schema 子集
 *
 * @param raw 原始 schema 节点
 * @returns 官方可接受的 schema 节点
 */
function sanitizeOfficialSchemaNode(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) {
    return {};
  }
  const node = raw;
  const annotations = pickOfficialAnnotations(node);
  const rawOneOf = node.oneOf;
  if (Array.isArray(rawOneOf) && rawOneOf.length >= 2) {
    return {
      oneOf: rawOneOf.map((branch) => sanitizeOfficialSchemaNode(branch)),
      ...annotations,
    };
  }
  const rawType = node.type;
  if (Array.isArray(rawType)) {
    const branches = rawType
      .filter((entry): entry is string => typeof entry === 'string' && (OFFICIAL_SCALAR_TYPES.has(entry) || OFFICIAL_CONTAINER_TYPES.has(entry)))
      .map((type) => sanitizeOfficialSchemaNode({ ...node, type }));
    if (branches.length >= 2) {
      return { oneOf: branches, ...annotations };
    }
    if (branches.length === 1 && branches[0]) {
      return { ...branches[0], ...annotations };
    }
    return annotations;
  }
  let typeValue: string | undefined = typeof rawType === 'string' ? rawType : undefined;
  if (typeValue === undefined) {
    if (Object.hasOwn(node, 'properties') || Object.hasOwn(node, 'required')) {
      typeValue = 'object';
    } else if (Object.hasOwn(node, 'items')) {
      typeValue = 'array';
    } else {
      return annotations;
    }
  }
  if (!OFFICIAL_SCALAR_TYPES.has(typeValue) && !OFFICIAL_CONTAINER_TYPES.has(typeValue)) {
    return annotations;
  }
  const result: Record<string, unknown> = { type: typeValue, ...annotations };
  if (typeValue === 'object') {
    const rawProperties = isRecord(node.properties) ? node.properties : {};
    const properties: Record<string, unknown> = {};
    for (const [name, schema] of Object.entries(rawProperties)) {
      properties[name] = sanitizeOfficialSchemaNode(schema);
    }
    result.properties = properties;
    if (Array.isArray(node.required)) {
      const required = node.required.filter(
        (entry): entry is string => typeof entry === 'string' && Object.hasOwn(properties, entry),
      );
      if (required.length > 0) {
        result.required = required;
      }
    }
    if (typeof node.additionalProperties === 'boolean') {
      result.additionalProperties = node.additionalProperties;
    }
  } else if (typeValue === 'array') {
    if (Object.hasOwn(node, 'items')) {
      result.items = sanitizeOfficialSchemaNode(node.items);
    }
  } else {
    const rawEnum = node.enum;
    if (
      Array.isArray(rawEnum) &&
      rawEnum.length > 0 &&
      rawEnum.every((entry) => scalarMatchesOfficialType(typeValue as string, entry) && toLosslessJson(entry) !== undefined)
    ) {
      result.enum = rawEnum;
    }
    if (Object.hasOwn(node, 'const')) {
      const rawConst = node.const;
      if (scalarMatchesOfficialType(typeValue, rawConst) && toLosslessJson(rawConst) !== undefined) {
        const enumValues = result.enum as unknown[] | undefined;
        if (enumValues === undefined || enumValues.includes(rawConst)) {
          result.const = rawConst;
        }
      }
    }
  }
  return result;
}

/**
 * 生成旧式简化工具的参数 schema（保底为合法 object schema）
 *
 * @param parameters 原始参数声明
 * @returns 无损 JSON 且属于官方子集的 JSON Schema
 */
function losslessParameters(parameters: unknown): Record<string, unknown> {
  const normalized = normalizeCordisToolParameters(isRecord(parameters) ? parameters : undefined);
  const sanitized = sanitizeOfficialSchemaNode(normalized);
  if (sanitized.type !== 'object' && !Array.isArray(sanitized.oneOf)) {
    return { type: 'object', properties: {}, ...pickOfficialAnnotations(sanitized) };
  }
  if (sanitized.type === 'object' && !isRecord(sanitized.properties)) {
    return { ...sanitized, properties: {} };
  }
  return sanitized;
}

/**
 * 生成官方完整定义的展示参数（无损 JSON，不改动合法定义）
 *
 * @param parameters 官方定义参数 schema
 * @returns 无损 JSON 的 schema
 */
function officialDisplayParameters(parameters: unknown): Record<string, unknown> {
  const cloned = toLosslessJson(parameters);
  return isRecord(cloned) ? cloned : { type: 'object', properties: {} };
}

/**
 * 旧式工具的通用内容渲染（字符串原文，其余 JSON 化）
 *
 * @param _args 模型参数
 * @param value 工具返回值
 * @returns 官方 content 块数组
 */
function renderLegacyToolContent(
  _args: unknown,
  value: unknown,
): Array<{ type: 'text'; text: string }> {
  if (value === undefined) {
    return [];
  }
  if (typeof value === 'string') {
    return [{ type: 'text', text: value }];
  }
  try {
    const serialized = JSON.stringify(value);
    return [{ type: 'text', text: typeof serialized === 'string' ? serialized : String(value) }];
  } catch {
    return [{ type: 'text', text: String(value) }];
  }
}

/**
 * 归一旧式简化工具为官方完整定义
 *
 * @param definition 旧式工具定义
 * @param name 校验后的工具名
 * @returns 官方完整定义
 */
function normalizeLegacyDefinition(
  definition: Record<string, unknown>,
  name: string,
  parameters: Record<string, unknown>,
): Record<string, unknown> {
  const legacyExecute = definition.execute as (...args: unknown[]) => unknown;
  const timeoutMs = definition.timeoutMs;
  return {
    name,
    description: typeof definition.description === 'string' ? definition.description : '',
    parameters,
    ...(typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? { timeoutMs }
      : {}),
    output: {
      schema: {},
      render: renderLegacyToolContent,
    },
    async execute(args: unknown, exec: unknown): Promise<unknown> {
      return await legacyExecute.call(definition, args, exec);
    },
  };
}

/**
 * 读取调用方上下文
 *
 * @param thisArg 调用时 this 指向的 shadow 对象
 * @param rawService 官方 ToolsService 实例
 * @returns 调用方上下文
 */
function resolveCallerContext(thisArg: unknown, rawService: Record<string, unknown>): CallerContextLike | undefined {
  const ownCtx = isRecord(thisArg) ? thisArg.ctx : undefined;
  if (isRecord(ownCtx)) {
    return ownCtx as CallerContextLike;
  }
  const serviceCtx = rawService.ctx;
  return isRecord(serviceCtx) ? (serviceCtx as CallerContextLike) : undefined;
}

/**
 * 解析工具注册的归属插件 id（作用域优先，其次 Loader 条目/fiber 名）
 *
 * @param callerCtx 调用方上下文
 * @returns 插件 id
 */
function resolveOwnerPluginId(callerCtx: CallerContextLike | undefined): string {
  const scoped = getScopedPluginId();
  if (scoped !== undefined && scoped !== '') {
    return scoped;
  }
  const fiber = callerCtx?.fiber;
  const entry = fiber?.entry;
  const optionId = entry?.options?.id;
  if (typeof optionId === 'string' && optionId !== '') {
    return optionId;
  }
  if (typeof entry?.id === 'string' && entry.id !== '') {
    return entry.id;
  }
  if (typeof fiber?.name === 'string' && fiber.name !== '') {
    return fiber.name;
  }
  return '(unknown)';
}

/**
 * 校验旧式工具定义（名、执行体、保留名）
 *
 * @param definition 旧式工具定义
 * @returns 校验后的工具名
 */
function validateLegacyDefinition(definition: Record<string, unknown>): string {
  const name = typeof definition.name === 'string' ? definition.name.trim() : '';
  if (!TOOL_NAME_PATTERN.test(name)) {
    throw new Error(`invalid cordis tool name "${name || '(empty)'}"`);
  }
  if (name === 'run_code') {
    throw new Error('tool name "run_code" is reserved and cannot be registered');
  }
  if (typeof definition.execute !== 'function') {
    throw new TypeError(`cordis tool "${name}" must declare execute()`);
  }
  return name;
}

/**
 * 为 `tools.include(registry)` 引入的 AgentToolRegistry 补宿主投影。
 *
 * 新版官方协议先注册到 registry，再把整个 registry include 进 ToolsService；
 * 它不再逐工具调用 `tools.register`。插件在 include 之后持续向同一个 registry
 * 注册工具，因此在 include 当下接管 registry.register，既保留官方按 agent 收窄
 * 的语义，也把每次注册同步投影给 IDE 工具目录和执行通道。
 *
 * @param registry 被 include 的官方工具 registry
 * @param ownerPluginId include 发生时所在插件 id
 * @returns 是否完成包装
 */
function wrapIncludedToolRegistry(registry: unknown, ownerPluginId: string): boolean {
  if (!isRecord(registry) || typeof registry.register !== 'function' || officialToolsBridgeState.wrappedRegistries.has(registry)) {
    return false;
  }
  officialToolsBridgeState.wrappedRegistries.add(registry);
  const rawRegister = registry.register as (
    this: unknown,
    definition: unknown,
    ...rest: unknown[]
  ) => (() => void) | undefined;

  registry.register = function wrappedIncludedRegister(
    this: unknown,
    definition: unknown,
    ...rest: unknown[]
  ): () => void {
    const rawDisposer = rawRegister.call(this, definition, ...rest);
    const disposeOfficial = typeof rawDisposer === 'function' ? rawDisposer : (): void => undefined;
    if (!isRecord(definition) || typeof definition.name !== 'string' || definition.name.trim() === '') {
      return disposeOfficial;
    }
    const name = definition.name.trim();
    const parameters = officialDisplayParameters(definition.parameters);
    let disposeProjection: (() => void) | undefined;
    try {
      disposeProjection = shareToolProjection(name, {
        pluginId: ownerPluginId,
        description: typeof definition.description === 'string' ? definition.description : '',
        inputSchema: parameters,
        definition: definition as unknown as CordisToolDefinitionLike,
      });
      officialRegisteredToolCounts.set(name, (officialRegisteredToolCounts.get(name) ?? 0) + 1);
    } catch (error) {
      try {
        disposeOfficial();
      } catch {
        // info 回滚清理失败不掩盖原始投影错误
      }
      throw error;
    }

    let disposed = false;
    return (): void => {
      if (disposed) return;
      disposed = true;
      const count = officialRegisteredToolCounts.get(name) ?? 0;
      if (count <= 1) {
        officialRegisteredToolCounts.delete(name);
      } else {
        officialRegisteredToolCounts.set(name, count - 1);
      }
      try {
        disposeProjection?.();
      } catch (error) {
        aiLogger.warn(`[cordis] registry tool projection cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      try {
        disposeOfficial();
      } catch (error) {
        aiLogger.warn(`[cordis] official registry tool cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
  };
  return true;
}

/**
 * 包装官方 ToolsService 实例的 register（幂等）
 *
 * @param service 官方 ToolsService 实例
 * @returns 是否完成包装
 */
export function wrapOfficialToolsService(service: unknown): boolean {
  if (!isRecord(service) || officialToolsBridgeState.wrappedServices.has(service)) {
    return false;
  }
  // info 仅包装官方 ToolsService 形状（layers/setRoot/include/register），不触碰旧式宿主适配器
  if (
    typeof service.register !== 'function' ||
    typeof service.setRoot !== 'function' ||
    typeof service.include !== 'function' ||
    !isRecord(service.layers)
  ) {
    return false;
  }
  officialToolsBridgeState.wrappedServices.add(service);
  const rawService = service;
  const originalRegister = service.register as (
    this: unknown,
    definition: unknown,
    options?: unknown,
  ) => (() => void) | undefined;
  const originalInclude = service.include as (
    this: unknown,
    registry: unknown,
  ) => (() => void) | undefined;

  /**
   * 注册工具：官方定义直通并投影；旧式定义归一后注册并投影
   *
   * @param this 调用时 shadow 对象（携带调用方 ctx）
   * @param definition 工具定义
   * @param options 注册选项（when 等旧式选项）
   * @returns 幂等撤销函数
   */
  function wrappedRegister(
    this: unknown,
    definition: unknown,
    options?: unknown,
  ): () => void {
    if (!isRecord(definition) || typeof definition.name !== 'string' || definition.name.trim() === '') {
      throw new TypeError('cordis tool must declare a non-empty name');
    }
    const official = isOfficialToolDefinition(definition);
    const name = official ? definition.name : validateLegacyDefinition(definition);
    const preparedParameters = official
      ? officialDisplayParameters(definition.parameters)
      : losslessParameters(definition.parameters);
    const prepared = official
      ? definition
      : normalizeLegacyDefinition(definition, name, preparedParameters);
    const description = typeof definition.description === 'string' ? definition.description : '';
    const inputSchema = preparedParameters;
    const hostDefinition = definition as unknown as CordisToolDefinitionLike;
    const callerCtx = resolveCallerContext(this, rawService);
    const pluginId = resolveOwnerPluginId(callerCtx);

    // info 官方注册先行：保留调用方作用域/effect/disposer 语义，冲突/非法定义由官方 fail-loud
    const rawDisposer = originalRegister.call(this, prepared, options);
    const disposeOfficial = typeof rawDisposer === 'function' ? rawDisposer : (): void => undefined;
    let disposeProjection: (() => void) | undefined;
    try {
      disposeProjection = shareToolProjection(name, {
        pluginId,
        description,
        inputSchema,
        definition: hostDefinition,
      });
      officialRegisteredToolCounts.set(name, (officialRegisteredToolCounts.get(name) ?? 0) + 1);
    } catch (error) {
      try {
        disposeOfficial();
      } catch {
        // info 回滚清理失败不掩盖原始投影错误
      }
      throw error;
    }

    let disposed = false;
    const cleanup = (): void => {
      if (disposed) return;
      disposed = true;
      const count = officialRegisteredToolCounts.get(name) ?? 0;
      if (count <= 1) {
        officialRegisteredToolCounts.delete(name);
      } else {
        officialRegisteredToolCounts.set(name, count - 1);
      }
      try {
        disposeProjection?.();
      } catch (error) {
        aiLogger.warn(`[cordis] tool projection cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      try {
        disposeOfficial();
      } catch (error) {
        aiLogger.warn(`[cordis] official tool cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    if (typeof callerCtx?.effect === 'function') {
      try {
        callerCtx.effect(() => () => cleanup(), 'host tool projection');
      } catch (error) {
        aiLogger.warn(`[cordis] tool projection effect binding failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return cleanup;
  }

  // info 普通函数赋值到实例自有属性：Cordis shadow 调用时 this 为调用方 shadow 对象
  service.register = wrappedRegister;
  service.include = function wrappedInclude(this: unknown, registry: unknown): (() => void) | undefined {
    if (isRecord(registry) && typeof registry.register === 'function') {
      const callerCtx = resolveCallerContext(this, rawService);
      wrapIncludedToolRegistry(registry, resolveOwnerPluginId(callerCtx));
    }
    return originalInclude.call(this, registry);
  };
  return true;
}

/**
 * 在根 Context 上监听官方 tools 服务出现并包装（返回取消监听函数）
 *
 * @param ctx 根 Context
 * @returns 取消监听函数
 */
export function installOfficialToolsCompat(ctx: unknown): () => void {
  if (!isRecord(ctx) || typeof ctx.on !== 'function') {
    return () => undefined;
  }
  const on = ctx.on as (
    event: string,
    listener: (name: unknown, value: unknown) => void,
    options?: { global?: boolean },
  ) => unknown;
  const off = on.call(ctx, 'internal/service', (name: unknown, value: unknown) => {
    if (name === 'tools' && value !== undefined) {
      wrapOfficialToolsService(value);
    }
  }, { global: true });
  return typeof off === 'function' ? (off as () => void) : () => undefined;
}

/**
 * 判定工具名是否曾通过官方 ToolsService 注册（宿主据此选择官方 execute 分支）
 *
 * @param name 工具名
 * @returns 是否存在官方注册
 */
export function isOfficialRegisteredToolName(name: string): boolean {
  return (officialRegisteredToolCounts.get(name) ?? 0) > 0;
}

/** 仅测试用：清空已包装标记（不影响已存在实例） */
export function resetOfficialToolsCompatForTest(): void {
  officialToolsBridgeState.wrappedServices = new WeakSet<object>();
  officialToolsBridgeState.wrappedRegistries = new WeakSet<object>();
  officialRegisteredToolCounts.clear();
  sharedToolProjections.clear();
}
