/**
 * tempDocumentLifecycleCore — 临时文档生命周期纯核心
 * 按 TTL 与容量（文件数、总字节）计算应回收的临时文档；
 * 只做判定，不执行文件系统操作，便于单测与复用。
 */

/** 临时文档默认保留时长（毫秒） */
export const TEMP_DOCUMENT_TTL_MS = 24 * 60 * 60 * 1000;

/** 临时文档默认数量上限 */
export const TEMP_DOCUMENT_MAX_COUNT = 50;

/** 临时文档默认总字节上限 */
export const TEMP_DOCUMENT_MAX_TOTAL_BYTES = 20 * 1024 * 1024;

/** 单份临时文档默认字节上限 */
export const TEMP_DOCUMENT_MAX_SINGLE_BYTES = 8 * 1024 * 1024;

/** 临时文档元信息 */
export interface TempDocumentMeta {
  /** 文件名 */
  name: string;
  /** 字节数 */
  bytes: number;
  /** 最后修改时间（毫秒） */
  mtimeMs: number;
}

/** 清理计划 */
export interface TempDocumentCleanupPlan {
  /** 超过保留期的文档 */
  expired: string[];
  /** 超出容量后被淘汰的文档（最旧优先） */
  overflow: string[];
}

/** 清理参数 */
export interface TempDocumentCleanupInput {
  /** 当前文档列表 */
  documents: readonly TempDocumentMeta[];
  /** 当前时间（毫秒） */
  nowMs: number;
  /** 保留期（毫秒） */
  ttlMs?: number;
  /** 数量上限 */
  maxCount?: number;
  /** 总字节上限 */
  maxTotalBytes?: number;
}

/**
 * 计算清理计划。
 * - 超过保留期（修改时间早于 now - ttl）的文档进入 expired；
 * - 剩余文档按修改时间从旧到新淘汰，直到数量与总字节均不超限。
 */
export function planTempDocumentCleanup(input: TempDocumentCleanupInput): TempDocumentCleanupPlan {
  const ttlMs = Math.max(0, input.ttlMs ?? TEMP_DOCUMENT_TTL_MS);
  const maxCount = Math.max(1, Math.floor(input.maxCount ?? TEMP_DOCUMENT_MAX_COUNT));
  const maxTotalBytes = Math.max(1, Math.floor(input.maxTotalBytes ?? TEMP_DOCUMENT_MAX_TOTAL_BYTES));
  const expired: string[] = [];
  const retained: TempDocumentMeta[] = [];
  for (const document of input.documents) {
    const age = input.nowMs - document.mtimeMs;
    // 未来时间视为有效，不按过期处理
    if (age >= ttlMs && age >= 0) {
      expired.push(document.name);
      continue;
    }
    retained.push(document);
  }
  // 旧文档优先淘汰，时间相同按名称稳定排序
  retained.sort((a, b) => (a.mtimeMs === b.mtimeMs ? a.name.localeCompare(b.name) : a.mtimeMs - b.mtimeMs));
  const overflow: string[] = [];
  let totalBytes = retained.reduce((sum, document) => sum + Math.max(0, document.bytes), 0);
  while (retained.length > maxCount || totalBytes > maxTotalBytes) {
    const victim = retained.shift();
    if (!victim) {
      break;
    }
    overflow.push(victim.name);
    totalBytes -= Math.max(0, victim.bytes);
  }
  return { expired, overflow };
}

/** Windows 保留设备名（避免创建无法访问的文件） */
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/**
 * 清理临时文档文件名。
 * 去掉目录段与路径分隔符，仅保留安全字符；空名回退 document。
 */
export function sanitizeTempDocumentName(raw: string): string {
  const base = raw.replace(/\\/g, '/').split('/').pop() ?? '';
  const cleaned = base
    .replace(/[^A-Za-z0-9._\u4e00-\u9fff-]+/g, '-')
    .replace(/^[.\s-]+/, '')
    .slice(0, 80);
  if (!cleaned) {
    return 'document';
  }
  return WINDOWS_RESERVED_NAME.test(cleaned) ? `_${cleaned}` : cleaned;
}
