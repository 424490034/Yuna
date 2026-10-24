/**
 * 国产四族本地精确计数后端
 *
 * 依赖 `@huggingface/tokenizers` 的 `Tokenizer`。该版本为纯 JS 实现，不含原生模块；
 * 其 API **不提供** `Tokenizer.fromFile`：词表需由调用方读盘并 JSON.parse，
 * 再以 `new Tokenizer(tokenizerJson, config)` 构造，`config` 传空对象即可。
 *
 * 计数口径：整段文本作为一段输入，取 `tokenizer.encode(text)` 返回的 token 数量。
 * 由于本仓按「段」累加、聊天模板由请求装配层统一套用，这里关闭特殊符号注入
 * （`add_special_tokens: false`），避免每段重复计入 BOS/EOS 一类的模板符号。
 *
 * 词表缺失属于正常情况（本机可能未下载词表）：此时后端判定为不可用，
 * 计数时抛出可识别错误（消息含「词表缺失」、族名与安装指引），由计量门面统一降级。
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  describeTokenizerTableInstallCommand,
  listTokenizerTableEntries,
  readCachedTokenizerTable,
  resolveTokenizerFamily,
  resolveTokenizerTablePath,
  verifyTokenizerTable,
  writeCachedTokenizerTable,
} from './tokenizerTableCore';
import type { TokenCountContext, TokenCounterBackend, TokenizerFamily } from './tokenizerTypes';

/** 分词器实例的最小形态（只用到 encode） */
interface TokenizerLike {
  /** 编码为 token id 序列 */
  encode(text: string, options?: { add_special_tokens?: boolean }): { ids: number[] };
}

/** 分词器构造器形态 */
type TokenizerConstructor = new (
  json: Record<string, unknown>,
  config: Record<string, unknown>,
) => TokenizerLike;

/** 词表模块导出形态 */
interface TokenizerModuleExport {
  /** 分词器构造器 */
  Tokenizer?: TokenizerConstructor;
}

/** 词表模块缓存（undefined 表示尚未加载） */
let tokenizerModuleCache: TokenizerModuleExport | null | undefined;

/** 已通过摘要校验的词表路径（每进程每文件只校验一次） */
const verifiedTablePaths = new Set<string>();

/**
 * 创建项目级 require 上下文
 *
 * 词表模块按需惰性载入：模块缺失或运行时不兼容时不影响计量链路本身。
 */
function createProjectRequire(): ((id: string) => unknown) | null {
  try {
    const anchor = typeof __filename === 'string' ? __filename : `${process.cwd()}/index.js`;
    return createRequire(anchor);
  } catch {
    return null;
  }
}

/**
 * 载入词表模块（失败时返回 null，由后端判定为不可用）
 */
function loadTokenizerModule(): TokenizerModuleExport | null {
  if (tokenizerModuleCache !== undefined) {
    return tokenizerModuleCache;
  }
  try {
    const projectRequire = createProjectRequire();
    if (!projectRequire) {
      tokenizerModuleCache = null;
      return tokenizerModuleCache;
    }
    // 词表模块为可选依赖，按需惰性载入，缺失时由后端判定为不可用
    const loaded: unknown = projectRequire('@huggingface/tokenizers');
    const exportShape =
      typeof loaded === 'object' && loaded !== null ? (loaded as TokenizerModuleExport) : null;
    tokenizerModuleCache = exportShape?.Tokenizer ? exportShape : null;
  } catch {
    tokenizerModuleCache = null;
  }
  return tokenizerModuleCache;
}

/**
 * 读取并解析本地词表文件
 */
function readTokenizerTableFile(filePath: string): Record<string, unknown> {
  const raw = readFileSync(filePath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('词表内容不是合法 JSON 对象');
  }
  return parsed as Record<string, unknown>;
}

/**
 * 校验词表摘要，失败时抛出带修复指引的错误
 */
function ensureTableIntegrity(family: TokenizerFamily, filePath: string): void {
  if (verifiedTablePaths.has(filePath)) {
    return;
  }
  const entry = listTokenizerTableEntries().find((item) => item.family === family);
  if (!entry) {
    return;
  }
  const result = verifyTokenizerTable(entry);
  if (!result.ok) {
    throw new Error(
      `词表完整性校验失败：${family} 表（${result.reason ?? 'unknown'}），` +
        `请执行 ${describeTokenizerTableInstallCommand(family)} 重新安装`,
    );
  }
  verifiedTablePaths.add(filePath);
}

/**
 * 加载指定族的本地词表（同进程同一路径只加载一次）
 */
function loadTokenizer(family: TokenizerFamily): TokenizerLike {
  const filePath = resolveTokenizerTablePath(family);
  if (!filePath || !existsSync(filePath)) {
    throw new Error(
      `词表缺失：${family} 族本地词表不存在（期望路径：${filePath ?? '未登记'}），` +
        `请先执行 ${describeTokenizerTableInstallCommand(family)} 完成安装`,
    );
  }
  ensureTableIntegrity(family, filePath);
  const cached = readCachedTokenizerTable<TokenizerLike>(filePath);
  if (cached) {
    return cached;
  }
  const TokenizerCtor = loadTokenizerModule()?.Tokenizer;
  if (!TokenizerCtor) {
    throw new Error(
      `词表加载失败：分词器模块不可用，${family} 族无法使用本地精确计数` +
        `（请确认已安装 @huggingface/tokenizers）`,
    );
  }
  let tokenizer: TokenizerLike;
  try {
    tokenizer = new TokenizerCtor(readTokenizerTableFile(filePath), {});
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`词表加载失败：${family} 族本地词表无法解析（${detail}）`);
  }
  return writeCachedTokenizerTable(filePath, tokenizer);
}

/**
 * 判断指定族的词表文件是否就位
 */
function isTableReady(family: TokenizerFamily): boolean {
  const filePath = resolveTokenizerTablePath(family);
  return filePath !== null && existsSync(filePath);
}

/**
 * 国产四族本地精确计数后端
 */
export const hfTokenizerCounter: TokenCounterBackend = {
  /** 后端标识 */
  id: 'hf-tokenizers',
  /** 可服务的编码族 */
  families: ['qwen', 'deepseek', 'kimi', 'glm'],
  /** 计量层级 */
  level: 'local-hf-exact',
  /**
   * 目标族词表就位即判定为可用；未指定上下文时任一族就位即视为可用
   */
  isAvailable(context?: TokenCountContext): boolean {
    if (context?.modelId) {
      return isTableReady(resolveTokenizerFamily(context.modelId, context.vendorId));
    }
    return listTokenizerTableEntries().some((entry) => isTableReady(entry.family));
  },
  /**
   * 逐段计数求和
   */
  count(texts: readonly string[], context: TokenCountContext): number {
    const family = resolveTokenizerFamily(context.modelId, context.vendorId);
    const tokenizer = loadTokenizer(family);
    let total = 0;
    for (const text of texts) {
      total += tokenizer.encode(text, { add_special_tokens: false }).ids.length;
    }
    return total;
  },
};
