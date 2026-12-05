/** 线程版本摘要的头部取样长度（字符） */
const VERSION_DIGEST_HEAD_CHARS = 2_048;
/** 线程版本摘要的尾部取样长度（字符） */
const VERSION_DIGEST_TAIL_CHARS = 2_048;
/** FNV-1a 初始偏移量 */
const FNV_OFFSET = 0x811c9dc5;
/** FNV-1a 质数 */
const FNV_PRIME = 0x01000193;

/** 版本计算所需的消息最小字段 */
export type ThreadVersionMessage = {
  role: string;
  content: string;
};

/** 版本计算所需的线程最小字段 */
export type ThreadVersionInput = {
  id: string;
  updatedAt: number;
  title: string;
  modelId?: string;
  hasUserMessages?: boolean;
  tokenUsage?: { inputTokens: number; outputTokens: number };
  fileStateCount: number;
  pinned: boolean;
  /** 末轮状态（参与版本：状态切换时增量列表必须回传该行） */
  turnStatus?: string;
  messages: readonly ThreadVersionMessage[];
};

/** 渲染层传入的线程版本提示（version 优先，未提供时兼容 updatedAt） */
export type ThreadVersionHint = {
  id: string;
  version?: string;
  updatedAt?: number;
};

/** 单步 FNV-1a 哈希 */
function updateFnvHash(hash: number, charCode: number): number {
  hash ^= charCode;
  return Math.imul(hash, FNV_PRIME) >>> 0;
}

/** 全量短文本哈希（仅用于版本载荷这类有界文本） */
function hashText(text: string): number {
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    hash = updateFnvHash(hash, text.charCodeAt(i));
  }
  return hash;
}

/** 有界文本摘要：头尾各取固定长度，长度参与摘要防同哈希误判 */
export function boundedThreadTextDigest(text: string): string {
  const len = text.length;
  if (len === 0) {
    return '0:0';
  }
  const head = Math.min(VERSION_DIGEST_HEAD_CHARS, len);
  const tail = Math.min(VERSION_DIGEST_TAIL_CHARS, len);
  let hash = FNV_OFFSET;
  if (len <= head + tail) {
    for (let i = 0; i < len; i++) {
      hash = updateFnvHash(hash, text.charCodeAt(i));
    }
  } else {
    for (let i = 0; i < head; i++) {
      hash = updateFnvHash(hash, text.charCodeAt(i));
    }
    hash = updateFnvHash(hash, 0);
    for (let i = len - tail; i < len; i++) {
      hash = updateFnvHash(hash, text.charCodeAt(i));
    }
  }
  return `${len}:${hash.toString(36)}`;
}

/** 生成线程行稳定版本：id/updatedAt/标题/用量/文件数/末两条消息摘要，全部有界 */
export function computeThreadRowVersion(input: ThreadVersionInput): string {
  const messageCount = input.messages.length;
  const last = messageCount > 0 ? input.messages[messageCount - 1] : undefined;
  const previous = messageCount > 1 ? input.messages[messageCount - 2] : undefined;
  const payload = [
    'thread-v1',
    input.id,
    String(input.updatedAt),
    boundedThreadTextDigest(input.title),
    input.modelId ?? '',
    input.hasUserMessages ? '1' : '0',
    `${input.tokenUsage?.inputTokens ?? 0}/${input.tokenUsage?.outputTokens ?? 0}`,
    String(input.fileStateCount),
    String(messageCount),
    last ? `${last.role}:${boundedThreadTextDigest(last.content)}` : '-',
    previous ? `${previous.role}:${boundedThreadTextDigest(previous.content)}` : '-',
    input.pinned ? '1' : '0',
    input.turnStatus ?? '',
  ].join('|');
  return `v1:${hashText(payload).toString(36)}`;
}

/** 生成列表/侧栏快照版本：按当前顺序聚合各线程版本 */
export function computeThreadListVersion(
  rows: ReadonlyArray<{ id: string; version: string }>,
): string {
  let hash = FNV_OFFSET;
  for (const row of rows) {
    const text = `${row.id}:${row.version}\n`;
    for (let i = 0; i < text.length; i++) {
      hash = updateFnvHash(hash, text.charCodeAt(i));
    }
  }
  return `l1:${rows.length}:${hash.toString(36)}`;
}

/** 解析渲染层版本提示；空/畸形返回 null 表示全量校准 */
export function parseThreadVersionHints(raw: unknown): Map<string, ThreadVersionHint> | null {
  if (!Array.isArray(raw) || raw.length === 0) {
    return null;
  }
  const hints = new Map<string, ThreadVersionHint>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as { id?: unknown; version?: unknown; updatedAt?: unknown };
    const id = typeof record.id === 'string' ? record.id : '';
    const version = typeof record.version === 'string' && record.version ? record.version : undefined;
    const updatedAt =
      typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt)
        ? record.updatedAt
        : undefined;
    if (!id || (version === undefined && updatedAt === undefined)) {
      continue;
    }
    hints.set(id, {
      id,
      ...(version !== undefined ? { version } : {}),
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    });
  }
  return hints.size > 0 ? hints : null;
}

/** 判断线程是否可跳过重算：有 version 比 version，旧调用方回落 updatedAt 比较 */
export function isThreadVersionUnchanged(
  hint: ThreadVersionHint | undefined,
  computedVersion: string,
  updatedAt: number,
): boolean {
  if (!hint) {
    return false;
  }
  if (hint.version) {
    return hint.version === computedVersion;
  }
  return hint.updatedAt === updatedAt;
}
