/**
 * 本地近似计量核心
 *
 * 优先使用离线 BPE 词表（bpe-lite）做近似计数；
 * 词表不可用时回落到本仓字符级口径，保证计量链路永远有结论、绝不抛错。
 */
import { createRequire } from 'node:module';
import { type TokenCounterBackend } from './tokenizerTypes';
// info 字符级降级口径委托共享 token 核心，避免与本仓其他估算点分叉
import { estimateTextTokens } from '../../../../../../shared/ai/tokenCore';

/** 近似计数器最小接口（与离线词表库的计数能力一致） */
export interface ApproximationTokenizer {
  /** 统计单段文本的 token 数 */
  count(text: string): number;
}

/** 降级原因：离线词表模块缺失 */
export const APPROX_TOKENIZER_UNAVAILABLE = 'approximation-tokenizer-unavailable';

/** 降级原因：离线词表运行异常 */
export const APPROX_TOKENIZER_ERROR = 'approximation-tokenizer-error';

/** 近似计数结论 */
export interface ApproximationCountResult {
  /** token 总数 */
  tokens: number;
  /** 是否已回落字符级口径 */
  degraded: boolean;
  /** 降级原因（未降级时缺省） */
  degradeReason?: string;
}

/** 词表加载缓存（undefined 表示尚未加载，null 表示不可用） */
let tokenizerCache: ApproximationTokenizer | null | undefined;

/** 离线词表库的导出形态 */
interface BpeLiteExport {
  /** 通用计数入口 */
  countTokens?: (text: string, provider?: string) => number;
  /** 词表实例工厂 */
  anthropic?: () => ApproximationTokenizer;
}

/** 把未知值收敛为离线词表库导出形态 */
function asBpeLiteExport(value: unknown): BpeLiteExport | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const countTokens = record.countTokens;
  const anthropic = record.anthropic;
  const hasCountTokens = typeof countTokens === 'function';
  const hasFactory = typeof anthropic === 'function';
  if (!hasCountTokens && !hasFactory) {
    return null;
  }
  return {
    countTokens: hasCountTokens ? (countTokens as (text: string, provider?: string) => number) : undefined,
    anthropic: hasFactory ? (anthropic as () => ApproximationTokenizer) : undefined,
  };
}

/**
 * 创建项目级 require 上下文
 *
 * 用于按需载入可选词表模块：词表缺失时不应影响计量链路本身。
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
 * 加载离线词表
 *
 * 词表属于可选运行时依赖：模块缺失时返回 null，由调用方回落字符级口径；
 * 采用惰性加载并缓存结果，避免进程启动阶段承担词表解析开销。
 */
function loadApproximationTokenizer(): ApproximationTokenizer | null {
  if (tokenizerCache !== undefined) {
    return tokenizerCache;
  }
  try {
    const projectRequire = createProjectRequire();
    if (!projectRequire) {
      tokenizerCache = null;
      return tokenizerCache;
    }
    // 词表模块为可选依赖，按需惰性载入，缺失时由调用方回落字符级口径
    const loaded: unknown = projectRequire('bpe-lite');
    const exportShape = asBpeLiteExport(loaded);
    if (!exportShape) {
      tokenizerCache = null;
      return tokenizerCache;
    }
    const countTokens = exportShape.countTokens;
    if (countTokens) {
      tokenizerCache = {
        count(text: string): number {
          return countTokens(text, 'anthropic');
        },
      };
      return tokenizerCache;
    }
    const factory = exportShape.anthropic;
    if (factory) {
      tokenizerCache = factory();
      return tokenizerCache;
    }
    tokenizerCache = null;
  } catch {
    tokenizerCache = null;
  }
  return tokenizerCache;
}

/**
 * 字符级口径估算 token 数
 *
 * 委托共享 token 核心：CJK 表意/假名/谚文按 1 token/字，其余字符按 4 字符 1 token 折算。
 */
export function estimateApproxTokens(text: string): number {
  return estimateTextTokens(text);
}

/** 字符级口径汇总 */
function sumCharLevelTokens(texts: readonly string[]): number {
  let tokens = 0;
  for (const text of texts) {
    tokens += estimateApproxTokens(text);
  }
  return tokens;
}

/**
 * 近似计数并给出降级结论
 *
 * 词表不可用或运行异常时回落字符级口径，并在结论里标记降级。
 */
export function countApproxTokensDetailed(texts: readonly string[]): ApproximationCountResult {
  const tokenizer = loadApproximationTokenizer();
  if (!tokenizer) {
    return {
      tokens: sumCharLevelTokens(texts),
      degraded: true,
      degradeReason: APPROX_TOKENIZER_UNAVAILABLE,
    };
  }
  try {
    let tokens = 0;
    for (const text of texts) {
      tokens += tokenizer.count(text);
    }
    return { tokens, degraded: false };
  } catch {
    return {
      tokens: sumCharLevelTokens(texts),
      degraded: true,
      degradeReason: APPROX_TOKENIZER_ERROR,
    };
  }
}

/**
 * 近似计数（词表缺失时自动回落字符级口径）
 */
export function countApproxTokens(texts: readonly string[]): number {
  return countApproxTokensDetailed(texts).tokens;
}

/** 本地近似计量后端（零网络兜底层） */
export const localApproximationCore: TokenCounterBackend = {
  id: 'bpe-lite',
  families: ['anthropic'],
  level: 'local-approx',
  isAvailable(): boolean {
    return true;
  },
  count(texts: readonly string[]): number {
    return countApproxTokens(texts);
  },
};
