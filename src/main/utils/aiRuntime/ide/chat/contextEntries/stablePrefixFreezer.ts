/**
 * 稳定前缀冻结器（身份键复用）
 *
 * 口径：同 scope 下身份一致（system 值 + 工具集修订号 + 工具名/描述/schema 内容引用）
 * 时直接复用冻结产物，跳过工具序列化与哈希；身份漂移时重建并按指纹比对——
 * 指纹一致复用旧对象，变化替换冻结。修订号变化同样视为身份失效（准确失效）。
 *
 * 行为等价保证：身份判定只做值/引用比较，不做任何序列化；身份一致必蕴含内容一致，
 * 从而复用产物与现算产物逐字节一致（schema 令牌仅解包厂商标识包装的内容引用，
 * 包装上的函数字段不参与前缀字节序列化，引用比较不产生误判）。
 */
import {
  readToolDescription,
  readToolName,
  readToolSchema,
  type StablePrefix,
} from './stablePrefix';

/** 冻结身份输入（廉价判定素材；不做 schema 序列化） */
export interface StablePrefixIdentityInput {
  /** system 正文（按值比较） */
  system: string;
  /** 工具定义集合（与现算入参同口径；schema 按内容引用判定） */
  tools: readonly unknown[];
  /** 工具集修订号（变化即身份失效；缺省为空串） */
  toolsRevision?: string;
}

/** 冻结读取结果（含复用信号） */
export interface StablePrefixFreezeResult {
  /** 冻结前缀产物（复用对象或新算对象，同输入下二者逐字节一致） */
  prefix: StablePrefix;
  /** 本次是否实际复用（true = 未执行任何序列化/哈希） */
  reused: boolean;
  /** 复用/未复用原因 */
  reason: StablePrefixFreezeReason;
}

/** 复用/未复用原因 */
export type StablePrefixFreezeReason =
  /** 身份一致：直接复用冻结产物 */
  | 'identity-hit'
  /** 首建：该 scope 无冻结条目 */
  | 'first-build'
  /** 身份漂移且指纹一致：重建后按指纹比对复用旧产物 */
  | 'drift-align'
  /** 身份漂移且指纹变化：替换冻结 */
  | 'drift-replace';

/** 默认容量上限（scope 数；超出按 LRU 淘汰最旧，防长驻进程无界增长） */
export const STABLE_PREFIX_FREEZER_MAX_ENTRIES = 64;

/** 容量选项 */
export interface StablePrefixFreezerOptions {
  /** 容量上限（缺省取默认常量；最小为 1） */
  maxEntries?: number;
}

/** 稳定前缀冻结器 */
export interface StablePrefixFreezer {
  /**
   * 读取冻结前缀：身份一致直接复用（不调用 build）；
    * 身份漂移经 build 重建后按指纹比对（一致复用旧产物，变化替换冻结）
   */
  get(
    scope: string,
    input: StablePrefixIdentityInput,
    build: (input: StablePrefixIdentityInput) => StablePrefix,
  ): StablePrefixFreezeResult;
}

/** 单工具身份（名称 + 描述 + schema 内容引用） */
interface ToolIdentity {
  /** 工具名 */
  name: string;
  /** 工具描述 */
  description: string;
  /** schema 身份令牌（包装解包后的内容引用） */
  schemaToken: unknown;
}

/** 冻结条目（产物 + 身份快照） */
interface FrozenEntry {
  /** 冻结前缀产物 */
  prefix: StablePrefix;
  /** system 正文身份 */
  system: string;
  /** 工具集修订号身份 */
  toolsRevision: string;
  /** 工具身份快照（与产物构建同口径） */
  tools: ToolIdentity[];
}

/**
 * 读取工具 schema 身份令牌
 *
 * 厂商标识包装（同时含 jsonSchema 与 validate 属性）解包为内容引用；
 * 其余（zod schema / 纯 JSON Schema / null）原样作为身份令牌。
 *
 * @param tool 工具定义
 * @returns 身份令牌
 */
function readSchemaIdentityToken(tool: unknown): unknown {
  const schema = readToolSchema(tool);
  if (
    schema !== null &&
    typeof schema === 'object' &&
    'jsonSchema' in schema &&
    'validate' in schema
  ) {
    const wrapped = schema as { jsonSchema?: unknown };
    return wrapped.jsonSchema;
  }
  return schema;
}

/**
 * 提取单工具身份
 *
 * @param tool 工具定义
 * @returns 工具身份
 */
function readToolIdentity(tool: unknown): ToolIdentity {
  return {
    name: readToolName(tool),
    description: readToolDescription(tool),
    schemaToken: readSchemaIdentityToken(tool),
  };
}

/**
 * 提取身份快照（与冻结产物构建同口径）
 *
 * @param input 身份输入
 * @returns 工具身份快照
 */
function extractIdentities(input: StablePrefixIdentityInput): ToolIdentity[] {
  return input.tools.map((tool) => readToolIdentity(tool));
}

/**
 * 判定身份是否一致（长度 + 逐槽值/引用比较；不含任何序列化）
 *
 * @param entry 冻结条目
 * @param input 最新身份输入
 * @returns 是否一致
 */
function isSameIdentity(entry: FrozenEntry, input: StablePrefixIdentityInput): boolean {
  if (entry.system !== input.system) {
    return false;
  }
  if (entry.toolsRevision !== (input.toolsRevision ?? '')) {
    return false;
  }
  if (entry.tools.length !== input.tools.length) {
    return false;
  }
  for (let index = 0; index < input.tools.length; index += 1) {
    const identity = readToolIdentity(input.tools[index]);
    const stored = entry.tools[index];
    if (
      identity.name !== stored.name ||
      identity.description !== stored.description ||
      identity.schemaToken !== stored.schemaToken
    ) {
      return false;
    }
  }
  return true;
}

/**
 * 创建稳定前缀冻结器（LRU 容量上限，超出淘汰最旧 scope）
 *
 * @param options 容量选项
 * @returns 冻结器实例
 */
export function createStablePrefixFreezer(
  options?: StablePrefixFreezerOptions,
): StablePrefixFreezer {
  const maxEntries = Math.max(1, options?.maxEntries ?? STABLE_PREFIX_FREEZER_MAX_ENTRIES);
  const cache = new Map<string, FrozenEntry>();
  return {
    get(
      scope: string,
      input: StablePrefixIdentityInput,
      build: (input: StablePrefixIdentityInput) => StablePrefix,
    ): StablePrefixFreezeResult {
      // LRU 刷新：先摘除旧条目（命中或重建路径都会重插到队尾）
      const stored = cache.get(scope);
      if (stored) {
        cache.delete(scope);
      }
      // 身份一致：直接复用冻结产物（跳过 build，零序列化零哈希）
      if (stored && isSameIdentity(stored, input)) {
        cache.set(scope, stored);
        return { prefix: stored.prefix, reused: true, reason: 'identity-hit' };
      }
      const next = build(input);
      // 指纹比对：身份漂移但内容同指纹（如 schema 引用更换内容未变），复用旧冻结产物
      if (stored && stored.prefix.fingerprint === next.fingerprint) {
        cache.set(scope, {
          prefix: stored.prefix,
          system: input.system,
          toolsRevision: input.toolsRevision ?? '',
          tools: extractIdentities(input),
        });
        return { prefix: stored.prefix, reused: false, reason: 'drift-align' };
      }
      // 指纹变化（或首建）：替换冻结
      cache.set(scope, {
        prefix: next,
        system: input.system,
        toolsRevision: input.toolsRevision ?? '',
        tools: extractIdentities(input),
      });
      if (cache.size > maxEntries) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) {
          cache.delete(oldest);
        }
      }
      return {
        prefix: next,
        reused: false,
        reason: stored ? 'drift-replace' : 'first-build',
      };
    },
  };
}
