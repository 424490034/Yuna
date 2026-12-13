/**
 * 词表资源核心
 *
 * 国产族本地精确计数依赖各官方词表文件：
 * - qwen / deepseek / glm：官方仓库 `tokenizer.json`（HF tokenizers 格式）；
 * - kimi：官方 `tiktoken.model`（字节 rank 表，官方不提供 tokenizer.json）。
 *
 * 词表体积较大（数 MB 至十余 MB），不入版本库，由 `scripts/build-tokenizer-tables.mjs`
 * 下载并做 SHA-256 校验后落到本地缓存目录；缺表时后端判定为不可用，由计量门面统一降级。
 *
 * 缓存目录解析顺序：环境变量 `YUAN_TOKENIZER_TABLE_DIR` 优先，缺省落在仓库内
 * `node_modules/.cache/yuna/tokenizer-tables`（位于 node_modules 下，天然不进版本库）。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { TokenDegradeReason, type TokenizerFamily } from './tokenizerTypes';

/** 词表缓存目录环境变量名 */
export const TOKENIZER_TABLE_DIR_ENV = 'YUAN_TOKENIZER_TABLE_DIR';

/** 词表本地源目录环境变量名（离线复现：从该目录取词表，不联网下载） */
export const TOKENIZER_TABLE_SOURCE_ENV = 'YUAN_TOKENIZER_TABLE_SOURCE';

/** 词表表项 */
export interface TokenizerTableEntry {
  /** 编码族 */
  family: TokenizerFamily;
  /** 缓存目录内的文件名 */
  fileName: string;
  /** 官方下载地址 */
  url: string;
  /** 登记的 SHA-256 摘要（空串表示未登记，表视为未验证） */
  sha256: string;
  /** 版本级表 id（缺省以族名作为表 id；目录路由按该 id 声明） */
  tableId?: string;
}

/** 词表校验结论 */
export interface TokenizerTableVerifyResult {
  /** 是否校验通过 */
  ok: boolean;
  /** 未通过原因（missing / table-unverified / sha-mismatch） */
  reason?: string;
}

/** 表清单：国产族各一份官方词表，摘要为空表示尚未登记
 * （qwen / deepseek / glm 为 HF tokenizer.json；kimi 为官方 tiktoken.model，
 * 官方不发布 kimi 的 tokenizer.json，kimi 走 kimiBpeCore 字节域 BPE 计数） */
const TOKENIZER_TABLE_ENTRIES: readonly TokenizerTableEntry[] = [
  {
    family: 'qwen',
    fileName: 'qwen-tokenizer.json',
    url: 'https://huggingface.co/Qwen/Qwen3-8B/resolve/main/tokenizer.json',
    sha256: 'aeb13307a71acd8fe81861d94ad54ab689df773318809eed3cbe794b4492dae4',
  },
  {
    family: 'deepseek',
    fileName: 'deepseek-tokenizer.json',
    url: 'https://huggingface.co/deepseek-ai/DeepSeek-V3/resolve/main/tokenizer.json',
    sha256: '621ac2e32d0dba658404412318818aaa8ce8cda492e59830109d8da6b517fb41',
  },
  {
    family: 'kimi',
    fileName: 'kimi-tokenizer.model',
    url: 'https://huggingface.co/moonshotai/Kimi-K2-Instruct/resolve/main/tiktoken.model',
    sha256: 'b6c497a7469b33ced9c38afb1ad6e47f03f5e5dc05f15930799210ec050c5103',
  },
  {
    family: 'glm',
    fileName: 'glm-tokenizer.json',
    url: 'https://huggingface.co/zai-org/GLM-4.6/resolve/main/tokenizer.json',
    sha256: '9340665016419c825c4bdabbcc9acc43b7ca2c68ce142724afa829abb1be5efd',
  },
];

/** 词表加载缓存（同一路径只加载一次，避免重复读盘与解析） */
const tokenizerTableCache = new Map<string, unknown>();

/** 厂商 id 到编码族的映射 */
const VENDOR_FAMILY_MAP: Readonly<Record<string, TokenizerFamily>> = {
  openai: 'openai',
  anthropic: 'anthropic',
  qwen: 'qwen',
  alibaba: 'qwen',
  aliyun: 'qwen',
  dashscope: 'qwen',
  modelscope: 'qwen',
  deepseek: 'deepseek',
  'deepseek-ai': 'deepseek',
  kimi: 'kimi',
  moonshot: 'kimi',
  moonshotai: 'kimi',
  glm: 'glm',
  chatglm: 'glm',
  zhipu: 'glm',
  zhipuai: 'glm',
  bigmodel: 'glm',
  'z-ai': 'glm',
  minimax: 'minimax',
  'minimax-cn': 'minimax',
  'minimax-code': 'minimax',
  'minimax-code-cn': 'minimax',
  'minimax-portal': 'minimax',
  'minimax-portal-cn': 'minimax',
  minimaxi: 'minimax',
};

/** 模型 id 关键字到编码族的映射（按数组顺序匹配，国产族优先于通用族） */
const MODEL_FAMILY_RULES: ReadonlyArray<{
  family: TokenizerFamily;
  pattern: RegExp;
}> = [
  { family: 'qwen', pattern: /qwen|qwq/i },
  { family: 'deepseek', pattern: /deepseek/i },
  { family: 'kimi', pattern: /kimi|moonshot/i },
  { family: 'glm', pattern: /glm|chatglm|zhipu/i },
  { family: 'minimax', pattern: /minimax/i },
  { family: 'anthropic', pattern: /claude/i },
  {
    family: 'openai',
    pattern: /^gpt|^chatgpt|^o[134](-|$)|davinci|codex/i,
  },
];

/**
 * 定位仓库根目录（自当前模块向上寻找带 package.json 的目录）
 */
function resolveRepoRoot(): string {
  let current = __dirname;
  for (let depth = 0; depth < 12; depth += 1) {
    if (existsSync(path.join(current, 'package.json'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return path.resolve(__dirname, '..', '..', '..', '..', '..', '..', '..');
}

/**
 * 解析词表缓存目录
 */
export function resolveTokenizerTableDir(): string {
  const custom = process.env[TOKENIZER_TABLE_DIR_ENV]?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  // info 安装包内词表随 resources 分发，优先于仓库缓存目录
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    const packaged = path.join(resourcesPath, 'tokenizer-tables');
    if (existsSync(packaged)) {
      return packaged;
    }
  }
  return path.join(resolveRepoRoot(), 'node_modules', '.cache', 'yuna', 'tokenizer-tables');
}

/**
 * 列出全部表项
 */
export function listTokenizerTableEntries(): TokenizerTableEntry[] {
  return TOKENIZER_TABLE_ENTRIES.map((entry) => ({ ...entry }));
}

/**
 * 解析指定族的词表文件路径（该族未登记词表时返回 null）
 */
export function resolveTokenizerTablePath(family: TokenizerFamily): string | null {
  const entry = TOKENIZER_TABLE_ENTRIES.find((item) => item.family === family);
  if (!entry) {
    return null;
  }
  return path.join(resolveTokenizerTableDir(), entry.fileName);
}

/**
 * 计算文件 SHA-256 摘要（十六进制小写）
 */
export function computeFileSha256(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

/**
 * 校验指定族的词表：文件缺失判为 missing，摘要未登记判为未验证，摘要不符判为不符
 *
 * 空 SHA 不再视为校验通过：未登记摘要的表一律按未验证处理，
 * 由计量门面降级到近似层并携带可观测原因。
 */
export function verifyTokenizerTable(entry: TokenizerTableEntry): TokenizerTableVerifyResult {
  const filePath = resolveTokenizerTablePath(entry.family);
  if (!filePath || !existsSync(filePath)) {
    return { ok: false, reason: 'missing' };
  }
  if (!entry.sha256) {
    return { ok: false, reason: TokenDegradeReason.TableUnverified };
  }
  const actual = computeFileSha256(filePath);
  if (actual !== entry.sha256) {
    return { ok: false, reason: TokenDegradeReason.ShaMismatch };
  }
  return { ok: true };
}

/**
 * 按表 id 查找表项（未显式声明 tableId 的族级表以族名作为表 id）
 */
export function findTokenizerTableEntryByTableId(tableId: string): TokenizerTableEntry | null {
  const normalized = tableId.trim().toLowerCase();
  const entry = TOKENIZER_TABLE_ENTRIES.find(
    (item) => (item.tableId ?? item.family) === normalized,
  );
  return entry ? { ...entry } : null;
}

/**
 * 判定表 id 对应的本地词表是否就位
 *
 * 用于观测「目录按版本声明」与「本地实际提供」的差异：
 * 未登记本地表项的表 id（如 Claude 版本级表）恒为未提供。
 */
export function isTokenizerTableProvidedForTableId(tableId: string): boolean {
  const entry = findTokenizerTableEntryByTableId(tableId);
  if (!entry) {
    return false;
  }
  const filePath = resolveTokenizerTablePath(entry.family);
  return filePath !== null && existsSync(filePath);
}

/**
 * 读取缓存的词表加载结果
 */
export function readCachedTokenizerTable<T>(filePath: string): T | undefined {
  return tokenizerTableCache.get(filePath) as T | undefined;
}

/**
 * 写入词表加载缓存并原样返回
 */
export function writeCachedTokenizerTable<T>(filePath: string, value: T): T {
  tokenizerTableCache.set(filePath, value);
  return value;
}

/**
 * 清空词表加载缓存（测试与词表热更新场景使用）
 */
export function clearTokenizerTableCache(): void {
  tokenizerTableCache.clear();
}

/**
 * 判定模型所属编码族（厂商 id 优先，其次按模型 id 关键字）
 */
export function resolveTokenizerFamily(modelId: string, vendorId?: string): TokenizerFamily {
  const vendor = vendorId?.trim().toLowerCase();
  if (vendor && VENDOR_FAMILY_MAP[vendor]) {
    return VENDOR_FAMILY_MAP[vendor];
  }
  const normalized = modelId.trim().toLowerCase();
  for (const rule of MODEL_FAMILY_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.family;
    }
  }
  return 'unknown';
}

/**
 * 生成指定族的词表安装指引（缺表时写入错误信息，引导执行构建脚本）
 */
export function describeTokenizerTableInstallCommand(family: TokenizerFamily): string {
  return `node scripts/build-tokenizer-tables.mjs --family ${family}`;
}
