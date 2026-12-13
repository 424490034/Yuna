/**
 * Codex 会话发现核心
 *
 * 口径：
 * - 只读扫描 sessions/.sessions/archived_sessions 目录；
 * - 元数据来自有界前缀中的 session_meta 记录，标题来自 session_index；
 * - 兼容 .jsonl 与 .jsonl.zst 两种转录文件。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import type { ForeignSessionInfo } from './foreignSessionTypes';
import {
  foreignPreview,
  foreignString,
  foreignTimestamp,
  isForeignRecord,
  parseForeignJsonl,
} from './foreignSessionRecordCore';
import { collectJsonlFiles, readCodexPrefix, transcriptId } from './foreignSessionFileCore';

/** 读取 Codex 标题索引 */
async function readCodexIndex(root: string): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const file = path.join(root, 'session_index.jsonl');
  const text = await fs.readFile(file, 'utf8').catch(() => '');
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    try {
      const value: unknown = JSON.parse(line);
      if (isForeignRecord(value)) {
        const id = foreignString(value, 'id');
        const name = foreignPreview(foreignString(value, 'thread_name'));
        if (id && name) {
          titles.set(id, name);
        }
      }
    } catch {
      continue;
    }
  }
  return titles;
}

/**
 * 列出 Codex 会话
 *
 * @param root Codex 数据根
 * @param maxSessions 最大条数
 * @returns 轻量元数据列表（按修改时间倒序）
 */
export async function listCodexSessions(root: string, maxSessions: number): Promise<ForeignSessionInfo[]> {
  const titles = await readCodexIndex(root);
  const roots = ['sessions', '.sessions', 'archived_sessions'].map((name) => path.join(root, name));
  const files = (await Promise.all(roots.map((directory) => collectJsonlFiles(directory)))).flat();
  const sessions: ForeignSessionInfo[] = [];
  for (const file of files.slice(0, maxSessions)) {
    try {
      const records = parseForeignJsonl(await readCodexPrefix(file), []);
      const meta = records.find((record) => record.value.type === 'session_meta');
      if (!meta || !isForeignRecord(meta.value.payload)) {
        continue;
      }
      const id = foreignString(meta.value.payload, 'id') ?? transcriptId(file);
      const stat = await fs.stat(file);
      const title = titles.get(id);
      sessions.push({
        source: 'codex',
        id,
        path: file,
        cwd: foreignString(meta.value.payload, 'cwd') ?? '',
        ...(title ? { title } : {}),
        createdAt: foreignTimestamp(meta.value.payload.timestamp, stat.birthtimeMs || stat.ctimeMs),
        modifiedAt: stat.mtimeMs,
      });
    } catch {
      continue;
    }
  }
  return sessions.sort((left, right) => right.modifiedAt - left.modifiedAt);
}
