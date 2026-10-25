/**
 * 稳定前缀（字节冻结）
 *
 * 口径：system 正文 + 工具定义序列共同构成「请求前缀字节序列」。
 * 工具按名称排序后序列化，保证与工具注册顺序无关；工具集一旦变化
 * （名称集合或 schema 变化）指纹随之变化，调用方据此判定前缀失效并重算。
 */
import { Buffer } from 'buffer';
import { createHash } from 'crypto';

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
function readToolName(tool: unknown): string {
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
function readToolDescription(tool: unknown): string {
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
function readToolSchema(tool: unknown): unknown {
  if (!isRecord(tool)) {
    return null;
  }
  return tool.inputSchema ?? tool.parameters ?? null;
}

/**
 * 序列化单个工具（名称 + 描述 + schema）
 *
 * @param tool 工具定义
 * @returns 序列化文本
 */
function serializeTool(tool: unknown): string {
  return stableStringify({
    description: readToolDescription(tool),
    inputSchema: readToolSchema(tool),
    name: readToolName(tool),
  });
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

/**
 * 计算稳定前缀（冻结字节序列）
 *
 * @param input 稳定前缀入参
 * @returns 稳定前缀快照
 */
/**
 * 稳定前缀冻结器
 *
 * 口径：同 scope（线程+模型）且指纹一致时复用同一对象；指纹变化即替换。
 */
export interface StablePrefixFreezer {
  /** 读取或构建冻结前缀 */
  get(scope: string, build: () => StablePrefix): StablePrefix;
}

/**
 * 创建稳定前缀冻结器
 *
 * @returns 冻结器实例
 */
export function createStablePrefixFreezer(): StablePrefixFreezer {
  const cache = new Map<string, StablePrefix>();
  return {
    get(scope: string, build: () => StablePrefix): StablePrefix {
      const next = build();
      const prev = cache.get(scope);
      if (prev && prev.fingerprint === next.fingerprint) {
        return prev;
      }
      cache.set(scope, next);
      return next;
    },
  };
}

/**
 * 计算稳定前缀快照
 *
 * @param input 稳定前缀入参
 * @returns 稳定前缀快照
 */
export function computeStablePrefix(input: StablePrefixInput): StablePrefix {
  const system = input.system ?? '';
  const tools = input.tools ?? [];
  const toolsRevision = input.toolsRevision ?? '';
  const bytes = [system, ...serializeTools(tools)].join(SEGMENT_SEPARATOR);
  return {
    bytes,
    byteLength: Buffer.byteLength(bytes, 'utf8'),
    toolsRevision,
    fingerprint: hashText(`${toolsRevision}\u0000${bytes}`),
  };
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
 * - `invalidate()` 清空快照并递增版本号（工具重连 / 配置热更后调用）。
 */
export class StablePrefixCache {
  /** 当前快照 */
  #snapshot: StablePrefix | null = null;
  /** 版本号（每次失效自增） */
  #version = 0;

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
    const next = computeStablePrefix(source);
    if (this.#snapshot && isSameStablePrefix(this.#snapshot, next)) {
      return false;
    }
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
  }
}
