/**
 * blobGcCore — blob 引用收集与孤儿判定纯核心（AG5）。
 *
 * 口径：会话文件/工件中的 `blob://<sha256>`（兼容 `blob:sha256:`）视为活跃引用；
 * 未被引用且超过写保护窗口的 blob 才可清理，避免误删尚未落盘的引用。
 */

/** blob 引用正则（两种历史写法统一收集 sha256 摘要） */
const BLOB_REF_PATTERN = /\bblob:(?:\/\/|sha256:)([a-f0-9]{64})\b/g;

/** 单个 blob 候选 */
export interface BlobCandidate {
  /** 内容哈希 */
  hash: string;
  /** 最后修改时间（毫秒） */
  mtimeMs: number;
}

/** 孤儿判定入参 */
export interface SelectOrphanInput {
  /** 仍被引用的哈希集合 */
  referenced: ReadonlySet<string>;
  /** 存储中的全部候选 */
  candidates: readonly BlobCandidate[];
  /** 当前时间（毫秒） */
  now: number;
  /** 写保护窗口（毫秒）：新写入/续期的 blob 不在本轮删除 */
  graceMs: number;
}

/**
 * 收集文本中的 blob 哈希。
 * @param text 会话/工件文本
 * @param into 目标集合（缺省新建）
 * @returns 收集后的集合
 */
export function collectBlobHashesFromText(
  text: string,
  into: Set<string> = new Set<string>(),
): Set<string> {
  for (const match of text.matchAll(BLOB_REF_PATTERN)) {
    const hash = match[1];
    if (hash) {
      into.add(hash);
    }
  }
  return into;
}

/**
 * 选出可删除的孤儿 blob。
 * @param input 引用集合、候选与写保护窗口
 * @returns 可删除哈希（保持候选顺序）
 */
export function selectOrphanBlobHashes(input: SelectOrphanInput): string[] {
  const cutoff = input.now - input.graceMs;
  const orphans: string[] = [];
  for (const candidate of input.candidates) {
    if (input.referenced.has(candidate.hash)) {
      continue;
    }
    if (candidate.mtimeMs > cutoff) {
      continue;
    }
    orphans.push(candidate.hash);
  }
  return orphans;
}
