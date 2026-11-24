// info 知识查询稳定游标分页：主键 + id 确定性排序，键集游标避免 offset 深翻页与重复/漏项

// info 游标版本号，格式变化时拒绝旧游标
const CURSOR_VERSION = 1;

// info 单页条目上限，防御异常大 limit 拖垮查询
const MAX_PAGE_LIMIT = 1000;

// info 游标排序键：primary 为业务排序字段，id 为确定性 tie-breaker
export interface KnowledgeCursorKey {
  primary: number | string;
  id: string;
}

// info 游标分页结果
export interface KnowledgeCursorPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

// info 游标分页参数
export interface KnowledgeCursorPageOptions<T> {
  limit: number;
  cursor?: string;
  keyOf: (item: T) => KnowledgeCursorKey;
}

// info 游标格式非法时抛出，交由调用方拒绝本次请求
export class KnowledgeCursorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KnowledgeCursorError';
  }
}

// info 校验游标排序键结构
function isValidCursorKey(value: unknown): value is KnowledgeCursorKey {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as { primary?: unknown; id?: unknown };
  const primaryValid =
    typeof candidate.primary === 'number'
      ? Number.isFinite(candidate.primary)
      : typeof candidate.primary === 'string';
  return primaryValid && typeof candidate.id === 'string';
}

// info 字符串按 UTF-16 码元比较，保证跨进程确定性
function compareString(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

// info 比较主键值：数字优先按数值，字符串按码元，类型不同时数字在前
function comparePrimary(a: number | string, b: number | string): number {
  if (typeof a === 'number' && typeof b === 'number') {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
  if (typeof a === 'string' && typeof b === 'string') {
    return compareString(a, b);
  }
  return typeof a === 'number' ? -1 : 1;
}

// info 比较两个游标排序键：先主键，再 id 作为确定性 tie-breaker
export function compareKnowledgeCursorKeys(
  a: KnowledgeCursorKey,
  b: KnowledgeCursorKey,
): number {
  const primaryDiff = comparePrimary(a.primary, b.primary);
  if (primaryDiff !== 0) {
    return primaryDiff;
  }
  return compareString(a.id, b.id);
}

// info 编码游标为 URL 安全字符串
export function encodeKnowledgeCursor(key: KnowledgeCursorKey): string {
  if (!isValidCursorKey(key)) {
    throw new KnowledgeCursorError('游标排序键非法');
  }
  const payload = JSON.stringify({ v: CURSOR_VERSION, p: key.primary, id: key.id });
  return Buffer.from(payload, 'utf-8').toString('base64url');
}

// info 解码游标并校验版本与字段，避免伪造游标破坏分页
export function decodeKnowledgeCursor(raw: string): KnowledgeCursorKey {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf-8'));
  } catch {
    throw new KnowledgeCursorError('游标格式非法');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new KnowledgeCursorError('游标格式非法');
  }

  const payload = parsed as { v?: unknown; p?: unknown; id?: unknown };
  if (payload.v !== CURSOR_VERSION || !isValidCursorKey({ primary: payload.p, id: payload.id })) {
    throw new KnowledgeCursorError('游标版本或字段非法');
  }

  return { primary: payload.p as number | string, id: payload.id as string };
}

// info 收敛单页条数，至少 1 且不超过上限
function resolveLimit(limit: number): number {
  if (!Number.isFinite(limit)) {
    return 1;
  }
  return Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.floor(limit)));
}

// info 二分查找首个严格大于游标键的位置
function findStartIndex<T>(
  sorted: Array<{ item: T; key: KnowledgeCursorKey }>,
  cursorKey: KnowledgeCursorKey,
): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (compareKnowledgeCursorKeys(sorted[mid].key, cursorKey) <= 0) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

// info 按确定性顺序分页：无游标取首页，有游标从游标之后继续，返回下一页游标
export function paginateKnowledgeByCursor<T>(
  items: readonly T[],
  options: KnowledgeCursorPageOptions<T>,
): KnowledgeCursorPage<T> {
  const limit = resolveLimit(options.limit);

  // info 空串视为首页，非空游标必须可解码
  const cursorKey =
    options.cursor && options.cursor.trim().length > 0
      ? decodeKnowledgeCursor(options.cursor.trim())
      : null;

  // info 先按 keyOf 生成的键排序，保证同主键时按 id 稳定
  const sorted = items
    .map((item) => ({ item, key: options.keyOf(item) }))
    .sort((a, b) => compareKnowledgeCursorKeys(a.key, b.key));

  // info 键集定位而非 offset 扫描
  const start = cursorKey ? findStartIndex(sorted, cursorKey) : 0;
  const pageEntries = sorted.slice(start, start + limit);
  const pageItems = pageEntries.map((entry) => entry.item);
  const hasMore = start + limit < sorted.length;
  const lastEntry = pageEntries[pageEntries.length - 1];
  const nextCursor = hasMore && lastEntry ? encodeKnowledgeCursor(lastEntry.key) : null;

  return { items: pageItems, nextCursor, hasMore };
}
