/**
 * 稳定前缀（字节冻结）
 *
 * 口径：system 正文 + 工具定义序列共同构成「请求前缀字节序列」。
 * 工具按名称排序后序列化，保证与工具注册顺序无关；工具集一旦变化
 * （名称集合或 schema 变化）指纹随之变化，调用方据此判定前缀失效并重算。
 */
import { Buffer } from 'buffer';
import { createHash } from 'crypto';
import {
  recordStablePrefixHit,
  recordStablePrefixInvalidate,
  recordStablePrefixMiss,
} from './stablePrefixStats';

/** 稳定前缀入参 */
export interface StablePrefixInput {
  /** system 正文 */
  system?: string;
  /** 工具定义集合 */
  tools?: unknown[];
  /** 工具集版本号（变化即失效） */
  toolsRevision?: string;
}

/** 稳定前缀快照 */
export interface StablePrefix {
  /** 冻结的字节序列（UTF-8 文本） */
  bytes: string;
  /** 字节长度 */
  byteLength: number;
  /** 工具集修订号 */
  toolsRevision: string;
  /** 内容指纹 */
  fingerprint: string;
}

/** 段分隔符（JSON 序列化结果不含裸换行，可安全用作分隔） */
const SEGMENT_SEPARATOR = '\n';

/** 指纹摘要长度（十六进制字符数） */
const FINGERPRINT_LENGTH = 32;

/**
 * 判定值是否为普通对象
 *
 * @param value 待判定值
 * @returns 是否为普通对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 规范化值（对象键按字典序排序，消除键序对字节的影响）
 *
 * @param value 待规范化值
 * @returns 规范化后的值
 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalize(item));
  }
  if (isRecord(value)) {
    const normalized: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      normalized[key] = canonicalize(value[key]);
    }
    return normalized;
  }
  return value;
}

/**
 * 稳定序列化（键序固定）
 *
 * @param value 待序列化值
 * @returns 序列化文本
 */
function stableStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value)) ?? '';
}

/**
 * 读取工具名
 *
 * @param tool 工具定义
 * @returns 工具名（缺失时为空串）
 */
export function readToolName(tool: unknown): string {
  if (!isRecord(tool)) {
    return '';
  }
  return typeof tool.name === 'string' ? tool.name : '';
}

/**
 * 读取工具描述
 *
 * @param tool 工具定义
 * @returns 工具描述（缺失时为空串）
 */
export function readToolDescription(tool: unknown): string {
  if (!isRecord(tool)) {
    return '';
  }
  return typeof tool.description === 'string' ? tool.description : '';
}

/**
 * 读取工具入参 schema（inputSchema 优先，parameters 兼容）
 *
 * @param tool 工具定义
 * @returns schema（缺失时为 null）
 */
export function readToolSchema(tool: unknown): unknown {
  if (!isRecord(tool)) {
    return null;
  }
  return tool.inputSchema ?? tool.parameters ?? null;
}

/** 单工具序列化缓存条目（WeakMap 随工具/schema 对象回收） */
interface ToolTextCacheEntry {
  /** 写入时工具名 */
  name: string;
  /** 写入时描述 */
  description: string;
  /** 序列化文本 */
  text: string;
}

/** 按 schema 引用缓存的序列化文本（工具包装对象每轮重建时仍可复用） */
let schemaTextCache = new WeakMap<object, ToolTextCacheEntry>();

/** 按工具引用缓存的序列化文本（无对象 schema 时兜底） */
let toolTextCache = new WeakMap<object, ToolTextCacheEntry>();

/**
 * 序列化单个工具（名称 + 描述 + schema）
 *
 * schema 为对象时按 schema 引用复用序列化结果，避免每轮对未变工具重复规范化；
 * 其余情况按工具引用缓存。
 *
 * @param tool 工具定义
 * @returns 序列化文本
 */
function serializeTool(tool: unknown): string {
  const name = readToolName(tool);
  const description = readToolDescription(tool);
  const schema = readToolSchema(tool);
  if (typeof schema === 'object' && schema !== null) {
    const cached = schemaTextCache.get(schema);
    if (cached && cached.name === name && cached.description === description) {
      return cached.text;
    }
    const text = stableStringify({ description, inputSchema: schema, name });
    schemaTextCache.set(schema, { name, description, text });
    return text;
  }
  if (isRecord(tool)) {
    const cached = toolTextCache.get(tool);
    if (cached && cached.name === name && cached.description === description) {
      return cached.text;
    }
    const text = stableStringify({ description, inputSchema: schema, name });
    toolTextCache.set(tool, { name, description, text });
    return text;
  }
  return stableStringify({ description, inputSchema: schema, name });
}

/**
 * 序列化工具集（按名称排序，与注册顺序无关）
 *
 * @param tools 工具定义集合
 * @returns 排序后的序列化文本列表
 */
function serializeTools(tools: readonly unknown[]): string[] {
  const items = tools.map((tool) => ({ name: readToolName(tool), text: serializeTool(tool) }));
  items.sort((left, right) => {
    if (left.name !== right.name) {
      return left.name < right.name ? -1 : 1;
    }
    if (left.text === right.text) {
      return 0;
    }
    return left.text < right.text ? -1 : 1;
  });
  return items.map((item) => item.text);
}

/**
 * 计算文本指纹
 *
 * @param text 待哈希文本
 * @returns 十六进制指纹
 */
function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, FINGERPRINT_LENGTH);
}

/**
 * 计算工具集指纹（与工具顺序无关）
 *
 * @param tools 工具定义集合
 * @returns 工具集指纹
 */
export function buildToolSetFingerprint(tools: unknown[]): string {
  return hashText(serializeTools(tools).join(SEGMENT_SEPARATOR));
}

/** 前缀结果 memo 条目上限（跨轮复用同身份前缀，避免重复全量 hash） */
const PREFIX_MEMO_MAX_ENTRIES = 8;

/** 单条前缀 memo 最大字节数（超出不驻留，防大前缀占用内存） */
const PREFIX_MEMO_MAX_BYTES = 512 * 1024;

/** 前缀结果 memo 条目 */
interface PrefixMemoEntry {
  /** system 正文 */
  system: string;
  /** 工具集修订号 */
  toolsRevision: string;
  /** 逐工具身份键 */
  identities: readonly ToolPrefixIdentity[];
  /** 冻结快照 */
  prefix: StablePrefix;
}

/** 前缀结果 memo（按最近使用顺序排列） */
let prefixMemoEntries: PrefixMemoEntry[] = [];

/** memo 命中计数 */
let prefixMemoHit = 0;

/** memo 未命中计数 */
let prefixMemoMiss = 0;

/**
 * 读取前缀 memo 计数（测试与观测使用）
 *
 * @returns memo 命中/未命中计数副本
 */
export function readStablePrefixMemoStats(): { hit: number; miss: number } {
  return { hit: prefixMemoHit, miss: prefixMemoMiss };
}

/** 重置前缀 memo 与工具序列化缓存（测试使用） */
export function resetStablePrefixMemo(): void {
  prefixMemoEntries = [];
  schemaTextCache = new WeakMap<object, ToolTextCacheEntry>();
  toolTextCache = new WeakMap<object, ToolTextCacheEntry>();
  prefixMemoHit = 0;
  prefixMemoMiss = 0;
}

/**
 * 判定 memo 条目身份是否一致（system + 修订号 + 逐工具身份）
 *
 * @param entry memo 条目
 * @param system system 正文
 * @param toolsRevision 工具集修订号
 * @param identities 逐工具身份键
 * @returns 是否一致
 */
function isSamePrefixMemo(
  entry: PrefixMemoEntry,
  system: string,
  toolsRevision: string,
  identities: readonly ToolPrefixIdentity[],
): boolean {
  if (entry.system !== system || entry.toolsRevision !== toolsRevision) {
    return false;
  }
  if (entry.identities.length !== identities.length) {
    return false;
  }
  for (let index = 0; index < identities.length; index += 1) {
    const stored = entry.identities[index];
    const live = identities[index];
    if (
      stored.name !== live.name ||
      stored.description !== live.description ||
      stored.schemaToken !== live.schemaToken
    ) {
      return false;
    }
  }
  return true;
}

/**
 * 取出身份一致的前缀 memo（命中后刷新 LRU 次序）
 *
 * @param system system 正文
 * @param toolsRevision 工具集修订号
 * @param identities 逐工具身份键
 * @returns 命中的快照；未命中返回 null
 */
function takePrefixMemo(
  system: string,
  toolsRevision: string,
  identities: readonly ToolPrefixIdentity[],
): StablePrefix | null {
  const index = prefixMemoEntries.findIndex((entry) =>
    isSamePrefixMemo(entry, system, toolsRevision, identities),
  );
  if (index < 0) {
    return null;
  }
  const [entry] = prefixMemoEntries.splice(index, 1);
  prefixMemoEntries.push(entry);
  return entry.prefix;
}

/**
 * 记录前缀 memo（有界 LRU，超大前缀不驻留）
 *
 * @param system system 正文
 * @param toolsRevision 工具集修订号
 * @param identities 逐工具身份键
 * @param prefix 冻结快照
 */
function rememberPrefixMemo(
  system: string,
  toolsRevision: string,
  identities: readonly ToolPrefixIdentity[],
  prefix: StablePrefix,
): void {
  if (prefix.byteLength > PREFIX_MEMO_MAX_BYTES) {
    return;
  }
  const index = prefixMemoEntries.findIndex((entry) =>
    isSamePrefixMemo(entry, system, toolsRevision, identities),
  );
  if (index >= 0) {
    prefixMemoEntries.splice(index, 1);
  }
  prefixMemoEntries.push({ system, toolsRevision, identities, prefix });
  if (prefixMemoEntries.length > PREFIX_MEMO_MAX_ENTRIES) {
    prefixMemoEntries.shift();
  }
}

/**
 * 计算稳定前缀快照
 *
 * 身份（system/修订号/工具键）一致时复用 memo，避免重复全量序列化与 hash；
 * 产物与现算结果逐字节一致，返回副本避免外部共享可变引用。
 *
 * @param input 稳定前缀入参
 * @returns 稳定前缀快照
 */
export function computeStablePrefix(input: StablePrefixInput): StablePrefix {
  const system = input.system ?? '';
  const tools = input.tools ?? [];
  const toolsRevision = input.toolsRevision ?? '';
  const identities = tools.map((tool) => buildToolPrefixIdentity(tool));
  const memoized = takePrefixMemo(system, toolsRevision, identities);
  if (memoized) {
    prefixMemoHit += 1;
    return { ...memoized };
  }
  prefixMemoMiss += 1;
  const bytes = [system, ...serializeTools(tools)].join(SEGMENT_SEPARATOR);
  const prefix: StablePrefix = {
    bytes,
    byteLength: Buffer.byteLength(bytes, 'utf8'),
    toolsRevision,
    fingerprint: hashText(`${toolsRevision}\u0000${bytes}`),
  };
  rememberPrefixMemo(system, toolsRevision, identities, prefix);
  return prefix;
}

/**
 * 判定两个稳定前缀是否等价（指纹与字节均一致）
 *
 * @param a 前缀 A
 * @param b 前缀 B
 * @returns 是否等价
 */
export function isSameStablePrefix(a: StablePrefix, b: StablePrefix): boolean {
  return a.fingerprint === b.fingerprint && a.bytes === b.bytes;
}

// ─── 前缀快照容器（首次构建冻结、显式失效、版本号） ───

/** 前缀来源（每次 build 时读取的最新内容） */
export interface StablePrefixSource {
  /** 系统提示词 */
  system?: string;
  /** 工具集（顺序无关） */
  tools?: unknown[];
  /** 工具集修订号 */
  toolsRevision?: string;
}

/**
 * 稳定前缀容器
 *
 * 口径：
 * - 首次 `build()` 冻结快照，后续 `build()` 复用同一字节序列（除非内容指纹变化或显式 `invalidate()`）；
 * - `build()` 返回本次是否**实际变化**（变为 true 意味着前缀缓存即将失效）；
 * - 稳态 fast-path：system 值与逐工具线上身份键（名称/描述/schema 内容引用）全部一致时，
 *   跳过整份序列化与指纹计算直接复用（schema 可能是活体 getter，身份判定绝不触碰 schema 内容）；
 * - 身份漂移但指纹一致（等价重建）：继续服务旧快照对象，保住下游按对象身份做 memo 的缓存稳定性；
 * - `invalidate()` 清空快照并递增版本号（工具重连 / 配置热更后调用）。
 */
export class StablePrefixCache {
  /** 当前快照 */
  #snapshot: StablePrefix | null = null;
  /** 版本号（每次失效自增） */
  #version = 0;
  /** fast-path 身份快照：上次构建的 system 正文 */
  #lastSystem: string | undefined = undefined;
  /** fast-path 身份快照：上次构建的逐工具线上身份 */
  #lastToolIdentity: readonly ToolPrefixIdentity[] | undefined = undefined;
  /** fast-path 身份快照：上次构建的工具集修订号 */
  #lastToolsRevision: string | undefined = undefined;

  /** 当前指纹（未构建时为占位） */
  get fingerprint(): string {
    return this.#snapshot?.fingerprint ?? '<unbuilt>';
  }

  /** 当前版本号 */
  get version(): number {
    return this.#version;
  }

  /** 是否已构建 */
  get built(): boolean {
    return this.#snapshot !== null;
  }

  /**
   * 构建（或复用）前缀快照
   *
   * @param source 最新前缀来源
   * @returns 本次是否发生了变化（true = 缓存即将失效）
   */
  build(source: StablePrefixSource): boolean {
    // 稳态 fast-path：廉价身份键全命中时零序列化直接复用
    if (this.#fastPathHit(source)) {
      recordStablePrefixHit();
      return false;
    }
    const next = computeStablePrefix(source);
    this.#recordFastPathKey(source);
    // 身份漂移但指纹一致：等价重建，继续服务旧快照对象（下游 memo 身份稳定）
    if (this.#snapshot && isSameStablePrefix(this.#snapshot, next)) {
      recordStablePrefixHit();
      return false;
    }
    recordStablePrefixMiss(this.#snapshot ? 'rebuild' : 'first-build');
    this.#snapshot = next;
    return true;
  }

  /** 读取当前快照（未构建时返回 null） */
  read(): StablePrefix | null {
    return this.#snapshot;
  }

  /** 显式失效（清空快照并递增版本号） */
  invalidate(): void {
    this.#snapshot = null;
    this.#version += 1;
    this.#lastSystem = undefined;
    this.#lastToolIdentity = undefined;
    this.#lastToolsRevision = undefined;
    recordStablePrefixInvalidate();
  }

  /**
   * 判定 fast-path 是否命中：system 值、工具集修订号与逐工具身份键全部一致
   *
   * @param source 最新前缀来源
   * @returns 是否命中
   */
  #fastPathHit(source: StablePrefixSource): boolean {
    if (this.#snapshot === null || this.#lastSystem === undefined || this.#lastToolIdentity === undefined) {
      return false;
    }
    const system = source.system ?? '';
    if (this.#lastSystem !== system) {
      return false;
    }
    const toolsRevision = source.toolsRevision ?? '';
    if (this.#lastToolsRevision !== toolsRevision) {
      return false;
    }
    const tools = source.tools ?? [];
    if (this.#lastToolIdentity.length !== tools.length) {
      return false;
    }
    for (let index = 0; index < tools.length; index += 1) {
      const stored = this.#lastToolIdentity[index];
      const live = buildToolPrefixIdentity(tools[index]);
      if (
        stored.name !== live.name ||
        stored.description !== live.description ||
        stored.schemaToken !== live.schemaToken
      ) {
        return false;
      }
    }
    return true;
  }

  /**
   * 记录 fast-path 身份键（重算路径执行一次）
   *
   * @param source 最新前缀来源
   */
  #recordFastPathKey(source: StablePrefixSource): void {
    this.#lastSystem = source.system ?? '';
    this.#lastToolsRevision = source.toolsRevision ?? '';
    this.#lastToolIdentity = (source.tools ?? []).map((tool) => buildToolPrefixIdentity(tool));
  }
}

/** 单工具线上身份（名称 + 描述 + schema 内容引用；引用比较不触碰 schema 内容） */
interface ToolPrefixIdentity {
  /** 工具名 */
  name: string;
  /** 工具描述 */
  description: string;
  /** schema 身份令牌（厂商标识包装解包后的内容引用） */
  schemaToken: unknown;
}

/**
 * 提取单工具线上身份（名称 + 描述 + schema 内容引用解包）
 *
 * @param tool 工具定义
 * @returns 工具线上身份
 */
function buildToolPrefixIdentity(tool: unknown): ToolPrefixIdentity {
  const schema = readToolSchema(tool);
  // 厂商标识包装（同时含 jsonSchema 与 validate 属性）解包为内容引用
  const schemaToken =
    schema !== null &&
    typeof schema === 'object' &&
    'jsonSchema' in schema &&
    'validate' in schema
      ? (schema as { jsonSchema?: unknown }).jsonSchema
      : schema;
  return {
    name: readToolName(tool),
    description: readToolDescription(tool),
    schemaToken,
  };
}
