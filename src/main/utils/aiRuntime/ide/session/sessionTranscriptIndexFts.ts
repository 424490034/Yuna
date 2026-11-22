/**
 * 会话转录索引 FTS5 能力层
 *
 * 口径：
 * - 打开库时探测 FTS5 是否可用（编译选项 + 临时虚拟表实测），不可用时整体降级为 LIKE 检索；
 * - FTS 索引损坏时先尝试定点重建，重建失败再降级，绝不因检索能力缺失阻断会话主流程；
 * - 降级原因写入 meta，供诊断读取。
 */

import type { DatabaseSync } from 'node:sqlite';

/** 检索模式：FTS5 全文或 LIKE 降级 */
export type TranscriptSearchMode = 'fts' | 'like';

/** FTS5 能力探测结论 */
export interface Fts5ProbeResult {
  /** 是否可用 */
  available: boolean;
  /** 不可用原因 */
  reason?: string;
}

/** FTS5 能力探测器（测试或宿主可注入） */
export type Fts5Probe = (db: DatabaseSync) => Fts5ProbeResult;

/** 降级原因写入 meta 的最大长度，避免元数据膨胀 */
const MAX_REASON_LENGTH = 500;

/** FTS5 建表与触发器 DDL（内容表外部存储） */
export const TRANSCRIPT_FTS_DDL = `
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(search_text, content='messages', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;
CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
END;
`;

/** 截断过长的降级原因 */
export function trimFtsReason(reason: string): string {
  return reason.length > MAX_REASON_LENGTH ? `${reason.slice(0, MAX_REASON_LENGTH)}…` : reason;
}

/** 默认 FTS5 能力探测：先看编译选项，再用临时虚拟表实测 */
export function probeFts5(db: DatabaseSync): Fts5ProbeResult {
  try {
    const row = db
      .prepare("SELECT sqlite_compileoption_used('ENABLE_FTS5') AS used")
      .get() as unknown as { used?: number } | undefined;
    if (row?.used === 0) {
      return { available: false, reason: 'SQLite 未启用 ENABLE_FTS5 编译选项' };
    }
  } catch {
    // 旧版 SQLite 无该函数：以临时虚拟表实测为准
  }
  try {
    db.exec('CREATE VIRTUAL TABLE temp.__transcript_fts5_probe USING fts5(x)');
    db.exec('DROP TABLE temp.__transcript_fts5_probe');
    return { available: true };
  } catch (error) {
    return { available: false, reason: trimFtsReason(`FTS5 模块不可用: ${String(error)}`) };
  }
}

/** 创建 FTS5 虚拟表与同步触发器（幂等） */
export function ensureFtsObjects(db: DatabaseSync): void {
  db.exec(TRANSCRIPT_FTS_DDL);
}

/** 丢弃 FTS5 触发器与虚拟表（尽力而为，供降级与重建使用） */
export function dropFtsObjects(db: DatabaseSync): void {
  for (const name of ['messages_ai', 'messages_ad']) {
    try {
      db.exec(`DROP TRIGGER IF EXISTS ${name}`);
    } catch {
      // 触发器不存在或已被移除
    }
  }
  try {
    db.exec('DROP TABLE IF EXISTS messages_fts');
  } catch {
    // 虚拟表模块缺失时保留残表，后续重建再处理
  }
}

/** 判断异常是否说明 FTS5 结构不可用（非临时锁冲突） */
export function isFtsStructureFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /no such (table|module|column)|malformed|not a database|fts5|inverted index/i.test(message);
}

/**
 * 从 MATCH 表达式解析短语词元
 *
 * @param match FTS5 MATCH 表达式（如 `"git commit"* "rebase"*`）
 * @returns 每个短语的词元数组
 */
export function parseMatchPhrases(match: string): string[][] {
  const phrases: string[][] = [];
  const pattern = /"([^"]*)"\*?/g;
  let found: RegExpExecArray | null;
  while ((found = pattern.exec(match)) !== null) {
    const tokens = found[1].split(/\s+/).filter((token) => token.length > 0);
    if (tokens.length > 0) {
      phrases.push(tokens);
    }
  }
  if (phrases.length === 0) {
    // 兼容未加引号的朴素表达式：仅收录字母/数字/中日韩词元
    const tokens = match.split(/\s+/).filter((token) => /^[\p{L}\p{N}]+$/u.test(token));
    if (tokens.length > 0) {
      phrases.push(tokens);
    }
  }
  return phrases;
}

/** 转义 LIKE 通配符（词元仅含字母数字与中日韩字，仍做防御性转义） */
export function escapeLikeToken(token: string): string {
  return token.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * 由短语词元生成 LIKE 模式
 *
 * @param tokens 短语词元
 * @returns 针对「空格包裹的检索文本」的模式；末词元按前缀命中
 */
export function likePatternForPhrase(tokens: readonly string[]): string {
  return `% ${tokens.map(escapeLikeToken).join(' ')}%`;
}

/**
 * 生成针对多短语的 LIKE 条件（全部短语 AND）
 *
 * @param phraseCount 短语数量
 * @returns 以 `m.search_text` 为列的 SQL 条件，参数占位从 startIndex 起编号
 */
export function buildLikeClause(phraseCount: number, startIndex = 1): string {
  const parts: string[] = [];
  for (let index = 0; index < phraseCount; index += 1) {
    parts.push(`(' ' || m.search_text || ' ') LIKE ?${startIndex + index} ESCAPE '\\'`);
  }
  return parts.join(' AND ');
}
