/**
 * memdir — IDE 会话记忆目录存储（memdir 约定）。
 *
 * 目录约定：`<工作区根>/.async/memory/`，入口索引为 MEMORY.md，
 * 主题文件为带 frontmatter 的 markdown（name/title/description/type）。
 * 供 workspaceRpc（统计/重建）与 ideChatService（抽取/读取工具）共用。
 */

import path from 'node:path';
import fs from 'node:fs/promises';

/** 会话记忆固定目录（相对工作区根） */
export const MEMORY_DIR = '.async/memory';

/** 记忆入口索引文件名 */
export const MEMORY_ENTRYPOINT_NAME = 'MEMORY.md';

/** 记忆索引条目上限（超出后按修改时间截断） */
export const MAX_MEMORY_FILES = 200;

/** 记忆主题文件头 */
export interface MemoryHeader {
  /** 工作区内相对路径（正斜杠） */
  filename: string;
  /** 绝对路径 */
  filePath: string;
  mtimeMs: number;
  title: string | null;
  description: string | null;
  type: string | null;
}

/** 待写入的记忆条目（由抽取管线产出） */
export interface MemoryNoteInput {
  title: string;
  description: string;
  type?: string;
  content: string;
}

/** 解析 markdown frontmatter 简单键值（name/title/description/type） */
function parseMemoryFrontmatter(head: string): Record<string, string> {
  const trimmed = head.trimStart();
  if (!trimmed.startsWith('---')) {
    return {};
  }
  const end = trimmed.indexOf('\n---', 3);
  if (end < 0) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const line of trimmed.slice(3, end).trim().split(/\r?\n/)) {
    const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (m) {
      out[m[1]] = (m[2] ?? '').replace(/^["']|["']$/g, '').trim();
    }
  }
  return out;
}

/** 递归收集记忆目录下主题文件（排除入口 MEMORY.md，上限截断） */
export async function scanMemoryTopicFiles(
  memoryDir: string,
): Promise<MemoryHeader[]> {
  const walk = async (relDir: string): Promise<string[]> => {
    let entries;
    try {
      entries = await fs.readdir(path.join(memoryDir, relDir), { withFileTypes: true });
    } catch {
      return [];
    }
    const out: string[] = [];
    for (const ent of entries) {
      const rel = relDir ? path.join(relDir, ent.name) : ent.name;
      if (ent.isDirectory()) {
        out.push(...(await walk(rel)));
      } else if (
        ent.isFile() &&
        ent.name.toLowerCase().endsWith('.md') &&
        ent.name !== MEMORY_ENTRYPOINT_NAME
      ) {
        out.push(rel.split(path.sep).join('/'));
      }
    }
    return out;
  };
  const relativeFiles = (await walk('')).slice(0, MAX_MEMORY_FILES);
  const settled = await Promise.allSettled(
    relativeFiles.map(async (filename): Promise<MemoryHeader> => {
      const filePath = path.join(memoryDir, filename);
      const stat = await fs.stat(filePath);
      const raw = await fs.readFile(filePath, 'utf-8');
      const head = raw.split(/\r?\n/).slice(0, 30).join('\n');
      const fm = parseMemoryFrontmatter(head);
      return {
        filename,
        filePath,
        mtimeMs: stat.mtimeMs,
        title: fm.name?.trim() || fm.title?.trim() || null,
        description: fm.description?.trim() || null,
        type: fm.type?.trim() || null,
      };
    }),
  );
  return settled
    .filter((r): r is PromiseFulfilledResult<MemoryHeader> => r.status === 'fulfilled')
    .map((r) => r.value)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, MAX_MEMORY_FILES);
}

/** 由主题文件头生成入口索引（按 type 分组排序，`- [title](path) - hook` 行） */
export function buildMemoryEntrypoint(headers: MemoryHeader[]): string {
  return headers
    .slice()
    .sort((a, b) => {
      const ta = a.type ?? 'zzz';
      const tb = b.type ?? 'zzz';
      return ta.localeCompare(tb) || a.filename.localeCompare(b.filename);
    })
    .map((m) => {
      const title = m.title?.trim() || path.basename(m.filename, '.md');
      const hook = m.description?.trim() || 'memory note';
      return `- [${title}](${m.filename.replace(/\\/g, '/')}) - ${hook}`;
    })
    .join('\n');
}

/** 由标题生成安全文件名段（保留中英文数字与常用符号） */
function slugify(title: string): string {
  return (
    title
      .replace(/[^\w\u4e00-\u9fa5-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'note'
  );
}

/**
 * 写入记忆条目并重建入口索引。
 * 返回本次新写入的相对文件名列表；失败抛出由调用方兜底。
 */
export async function appendMemoryNotes(
  root: string,
  notes: MemoryNoteInput[],
): Promise<string[]> {
  const memoryDir = path.join(root, MEMORY_DIR);
  await fs.mkdir(memoryDir, { recursive: true });
  const written: string[] = [];
  const day = new Date().toISOString().slice(0, 10);
  for (const note of notes.slice(0, 3)) {
    const filename = `${day}-${randomSlug()}-${slugify(note.title)}.md`;
    const frontmatter =
      `---\n` +
      `name: ${note.title.replace(/\r?\n/g, ' ').trim()}\n` +
      `description: ${note.description.replace(/\r?\n/g, ' ').trim()}\n` +
      (note.type ? `type: ${note.type.trim()}\n` : '') +
      `---\n\n`;
    await fs.writeFile(
      path.join(memoryDir, filename),
      `${frontmatter}${note.content.trim()}\n`,
      'utf-8',
    );
    written.push(filename);
  }
  if (written.length > 0) {
    const headers = await scanMemoryTopicFiles(memoryDir);
    await fs.writeFile(
      path.join(memoryDir, MEMORY_ENTRYPOINT_NAME),
      buildMemoryEntrypoint(headers),
      'utf-8',
    );
  }
  return written;
}

/** 读取记忆入口索引全文（不存在返回 null） */
export async function readMemoryEntrypoint(root: string): Promise<string | null> {
  try {
    return await fs.readFile(
      path.join(root, MEMORY_DIR, MEMORY_ENTRYPOINT_NAME),
      'utf-8',
    );
  } catch {
    return null;
  }
}

/** 读取记忆主题文件正文（仅限记忆目录内，防穿越；不存在返回 null） */
export async function readMemoryTopicFile(
  root: string,
  filename: string,
): Promise<string | null> {
  const normalized = filename.replace(/\\/g, '/');
  if (normalized.includes('..')) {
    return null;
  }
  const memoryDir = path.join(root, MEMORY_DIR);
  const target = path.resolve(memoryDir, normalized);
  const dirWithSep = memoryDir.endsWith(path.sep) ? memoryDir : memoryDir + path.sep;
  if (target !== memoryDir && !target.startsWith(dirWithSep)) {
    return null;
  }
  try {
    return await fs.readFile(target, 'utf-8');
  } catch {
    return null;
  }
}

/** 生成短随机段（文件名防碰撞） */
function randomSlug(): string {
  return Math.random().toString(36).slice(2, 8);
}
