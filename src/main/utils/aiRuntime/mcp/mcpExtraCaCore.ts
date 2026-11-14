// info MCP 自定义 CA 解析与合并
// info 支持内联 PEM 与文件路径，非法证书必须抛出可读错误而不是退回系统证书

import fs from 'node:fs';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';

// info 自定义 CA 错误码
export type McpExtraCaErrorCode =
  | 'CA_EMPTY'
  | 'CA_FILE_MISSING'
  | 'CA_FILE_READ_FAILED'
  | 'CA_PEM_INVALID';

// info 自定义 CA 错误：携带可判定的错误码与可读文案
export class McpExtraCaError extends Error {
  // info 错误分类
  readonly code: McpExtraCaErrorCode;

  // info 构造错误并保留底层原因
  constructor(
    code: McpExtraCaErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'McpExtraCaError';
    this.code = code;
  }
}

// info 显式来源
export interface McpExtraCaInput {
  // info 内联 PEM 内容
  pem?: string;
  // info PEM 文件路径
  filePath?: string;
}

// info 解析结果
export interface ResolvedMcpExtraCa {
  // info 归一化后的 PEM 文本
  pem: string;
  // info 实际来源
  source: 'inline' | 'file' | 'env-inline' | 'env-file';
}

// info 环境变量名（与 Node 的额外根证书约定一致）
const ENV_EXTRA_CA = 'NODE_EXTRA_CA_CERTS';

// info 缓存项，按文件路径与修改时间失效
interface ExtraCaCacheEntry {
  // info 缓存键
  key: string;
  // info 缓存值
  value: ResolvedMcpExtraCa;
}

// info 最近一次解析结果
let cacheEntry: ExtraCaCacheEntry | undefined;

// info PEM 证书块匹配
const PEM_BLOCK_PATTERN = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;

// info 清理缓存（供测试与证书轮换场景使用）
export function __resetMcpExtraCaCache(): void {
  cacheEntry = undefined;
}

// info 校验单个或多个 PEM 证书块，返回归一化文本
function validateCaPem(raw: string, label: string): string {
  const expanded = raw.replace(/\\n/g, '\n').trim();
  if (!expanded) {
    throw new McpExtraCaError('CA_EMPTY', `自定义 CA 为空（${label}）`);
  }
  const blocks = expanded.match(PEM_BLOCK_PATTERN);
  if (!blocks || blocks.length === 0) {
    throw new McpExtraCaError(
      'CA_PEM_INVALID',
      `自定义 CA 不是有效的 PEM 证书（${label}）`,
    );
  }
  for (const block of blocks) {
    try {
      new X509Certificate(block);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new McpExtraCaError(
        'CA_PEM_INVALID',
        `自定义 CA 证书解析失败（${label}）：${reason}`,
        { cause: error },
      );
    }
  }
  return blocks.join('\n');
}

// info 从文件读取并校验 PEM，文件不存在或读取失败均给出可读错误
function resolveFromFile(
  filePath: string,
  source: 'file' | 'env-file',
): ResolvedMcpExtraCa {
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(filePath).mtimeMs;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      throw new McpExtraCaError(
        'CA_FILE_MISSING',
        `自定义 CA 文件不存在：${filePath}`,
        { cause: error },
      );
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new McpExtraCaError(
      'CA_FILE_READ_FAILED',
      `自定义 CA 文件无法访问：${filePath}（${reason}）`,
      { cause: error },
    );
  }

  const cacheKey = `${source}:${filePath}@${mtimeMs}`;
  if (cacheEntry?.key === cacheKey) return cacheEntry.value;

  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new McpExtraCaError(
      'CA_FILE_READ_FAILED',
      `自定义 CA 文件读取失败：${filePath}（${reason}）`,
      { cause: error },
    );
  }

  const value: ResolvedMcpExtraCa = {
    pem: validateCaPem(raw, filePath),
    source,
  };
  cacheEntry = { key: cacheKey, value };
  return value;
}

// info 解析内联 PEM
function resolveFromInline(raw: string, source: 'inline' | 'env-inline'): ResolvedMcpExtraCa {
  const cacheKey = `${source}:${raw}`;
  if (cacheEntry?.key === cacheKey) return cacheEntry.value;
  const value: ResolvedMcpExtraCa = {
    pem: validateCaPem(raw, source === 'inline' ? '内联 PEM' : ENV_EXTRA_CA),
    source,
  };
  cacheEntry = { key: cacheKey, value };
  return value;
}

// info 将服务器 extraCa 字符串归一化为显式输入：含 PEM 头视为内联，否则视为文件路径
export function normalizeMcpExtraCaInput(raw?: string): McpExtraCaInput | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  return value.includes('-----BEGIN') ? { pem: value } : { filePath: value };
}

// info 解析自定义 CA：显式入参优先，其次读取环境变量；未配置返回 undefined
export function resolveMcpExtraCa(input?: McpExtraCaInput): ResolvedMcpExtraCa | undefined {
  if (input?.pem !== undefined) {
    return resolveFromInline(input.pem, 'inline');
  }
  if (input?.filePath !== undefined) {
    return resolveFromFile(input.filePath, 'file');
  }

  const envRaw = process.env[ENV_EXTRA_CA]?.trim();
  if (!envRaw) return undefined;
  if (envRaw.includes('-----BEGIN')) {
    return resolveFromInline(envRaw, 'env-inline');
  }
  return resolveFromFile(envRaw, 'env-file');
}

// info 将自定义 CA 追加到系统根证书之后并去重
export function mergeCaWithSystemRoots(extraCa?: string): string[] | undefined {
  if (!extraCa?.trim()) return undefined;
  const merged = [...tls.rootCertificates];
  const normalized = extraCa.trim();
  if (!merged.includes(normalized)) merged.push(normalized);
  return merged;
}
