/**
 * memdir — IDE 会话记忆目录存储（memdir 约定）。
 *
 * 目录约定：`<工作区根>/.yuna/memory/`，入口索引为 MEMORY.md，
 * 主题文件为带 frontmatter 的 markdown（name/title/description/type）。
 * 供 workspaceRpc（统计/重建）与 ideChatService（抽取/读取工具）共用。
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import { decodeTextBuffer } from '../../core/textEncoding';
import { redactMemoryTextFields } from './memoryRuntimeCore';
import {
  normalizeTrustTier,
  parseTrustTierFromFrontmatter,
  parseVeracityFromFrontmatter,
  veracityFromSource,
  type TrustTier,
  type Veracity,
} from './memoryTrustCore';

/** 会话记忆固定目录（相对工作区根） */
export const MEMORY_DIR = '.yuna/memory';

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
  /** 语义可信度（frontmatter 透传；缺省视为 unknown） */
  veracity?: Veracity;
  /** 来源可信度分层（frontmatter 透传；缺省视为 STATED） */
  trustTier?: TrustTier;
}

/** 待写入的记忆条目（由抽取管线产出；category 为可选子目录） */
export interface MemoryNoteInput {
  title: string;
  description: string;
  type?: string;
  content: string;
  category?: string;
  /** 写入来源（决定 trustTier；抽取管线缺省 extraction → DERIVED） */
  source?: string;
  /** 显式语义可信度（缺省按来源推导：抽取类为 inferred） */
  veracity?: Veracity;
  /** 显式来源可信度分层（缺省按来源推导；重写保留原层级） */
  trustTier?: TrustTier;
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

/** 递归收集记忆目录下主题文件（排除入口 MEMORY.md，默认按索引上限截断） */
export async function scanMemoryTopicFiles(
  memoryDir: string,
  limit: number = MAX_MEMORY_FILES,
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
        ent.name !== MEMORY_ENTRYPOINT_NAME &&
        // info USER.md 为聚合画像（无 frontmatter），排除出主题清单与索引避免噪音
        ent.name.toUpperCase() !== 'USER.MD'
      ) {
        out.push(rel.split(path.sep).join('/'));
      }
    }
    return out;
  };
  const relativeFiles = (await walk('')).slice(0, limit);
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
        // info 写入可信度分级随 frontmatter 出表，供召回侧降权
        veracity: parseVeracityFromFrontmatter(fm.veracity),
        trustTier: parseTrustTierFromFrontmatter(fm.trustTier),
      };
    }),
  );
  return settled
    .filter((r): r is PromiseFulfilledResult<MemoryHeader> => r.status === 'fulfilled')
    .map((r) => r.value)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, limit);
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
 * 合并记忆正文（跨会话同标题写入时去重合并，保留历史行）
 *
 * @param existing 既有正文
 * @param incoming 新正文
 * @returns 合并正文（上限 4000 字符）
 */
function mergeMemoryBody(existing: string, incoming: string): string {
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const source of [existing, incoming]) {
    for (const raw of source.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || seen.has(line)) {
        continue;
      }
      seen.add(line);
      lines.push(line);
    }
  }
  return lines.join('\n').slice(0, 4000);
}

/**
 * 写入记忆条目并重建入口索引。
 * 支持可选 category 子目录（单层、清洗后合法名，防穿越）；单次上限 5 条。
 * 返回本次新写入的相对文件名列表；失败抛出由调用方兜底。
 */
export async function appendMemoryNotes(
  root: string,
  notes: MemoryNoteInput[],
): Promise<string[]> {
  const memoryDir = path.join(root, MEMORY_DIR);
  await fs.mkdir(memoryDir, { recursive: true });
  const written: string[] = [];
  for (const note of notes.slice(0, 5)) {
    // info 落盘前统一脱敏，避免密钥写入记忆并回注上下文
    const safeTitle = redactMemoryTextFields(note.title.replace(/\r?\n/g, ' ').trim());
    const safeDescription = redactMemoryTextFields(note.description.replace(/\r?\n/g, ' ').trim());
    const safeContent = redactMemoryTextFields(note.content.trim());
    // info 子目录清洗：仅保留安全字符，拒绝空目录穿越
    const category = (note.category ?? '').trim().replace(/[^\w-]+/g, '-');
    const targetDir = category && category !== '-' ? path.join(memoryDir, category) : memoryDir;
    if (!targetDir.startsWith(memoryDir)) {
      continue;
    }
    await fs.mkdir(targetDir, { recursive: true });
    // info 文件名由脱敏后的标题 slug 生成，避免敏感片段进入路径
    const filename = category
      ? `${category}/${slugify(safeTitle)}.md`
      : `${slugify(safeTitle)}.md`;
    // info 写入可信度分级：来源推导 trustTier，抽取类默认 inferred（语义未经用户直述确认）
    const source = note.source ?? 'extraction';
    const trustTier = normalizeTrustTier(note.trustTier, source);
    const veracity = note.veracity ?? veracityFromSource(source);
    const frontmatter =
      `---\n` +
      `name: ${safeTitle}\n` +
      `description: ${safeDescription}\n` +
      (note.type ? `type: ${note.type.trim()}\n` : '') +
      `veracity: ${veracity}\n` +
      `trustTier: ${trustTier}\n` +
      `updated: ${new Date().toISOString()}\n` +
      `---\n\n`;
    // info 原子写入（临时文件 + rename）：写入中断不留半写主题文件
    const targetPath = path.join(memoryDir, filename);
    // info 跨会话同标题写入：与既有正文去重合并，避免后写覆盖历史记忆
    let content = safeContent;
    try {
      const existing = await fs.readFile(targetPath, 'utf-8');
      const matched = existing.match(/^---[\s\S]*?\n---\n\n([\s\S]*)$/);
      const existingBody = matched?.[1] ?? '';
      if (existingBody.trim()) {
        content = mergeMemoryBody(existingBody, safeContent);
      }
    } catch {
      // info 文件不存在即首次写入
    }
    const tmpPath = `${targetPath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    try {
      await fs.writeFile(tmpPath, `${frontmatter}${content}\n`, 'utf-8');
      await fs.rename(tmpPath, targetPath);
    } catch (err) {
      await fs.rm(tmpPath, { force: true }).catch(() => undefined);
      throw err;
    }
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

/** 重建入口索引（主题文件变更后统一调用） */
export async function rebuildMemoryIndex(root: string): Promise<void> {
  const memoryDir = path.join(root, MEMORY_DIR);
  const headers = await scanMemoryTopicFiles(memoryDir);
  await fs.writeFile(
    path.join(memoryDir, MEMORY_ENTRYPOINT_NAME),
    buildMemoryEntrypoint(headers),
    'utf-8',
  );
}

/**
 * 覆盖写入单个记忆主题文件（重写管线使用，不与既有正文合并）
 *
 * @param root 工作区根
 * @param filename 记忆目录内相对文件名
 * @param note 记忆条目
 * @returns 是否写入成功
 */
export async function writeMemoryTopicFile(
  root: string,
  filename: string,
  note: MemoryNoteInput,
): Promise<boolean> {
  const normalized = filename.replace(/\\/g, '/').replace(/^\/+/, '');
  if (
    !normalized ||
    normalized.includes('..') ||
    !normalized.toLowerCase().endsWith('.md') ||
    normalized.toUpperCase() === MEMORY_ENTRYPOINT_NAME ||
    normalized.toUpperCase() === 'USER.MD'
  ) {
    return false;
  }
  const memoryDir = path.join(root, MEMORY_DIR);
  const targetPath = path.resolve(memoryDir, normalized);
  const dirWithSep = memoryDir.endsWith(path.sep) ? memoryDir : memoryDir + path.sep;
  if (!targetPath.startsWith(dirWithSep)) {
    return false;
  }
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const safeTitle = redactMemoryTextFields(note.title.replace(/\r?\n/g, ' ').trim());
  const safeDescription = redactMemoryTextFields(
    note.description.replace(/\r?\n/g, ' ').trim(),
  );
  const safeContent = redactMemoryTextFields(note.content.trim());
  const source = note.source ?? 'extraction';
  const trustTier = normalizeTrustTier(note.trustTier, source);
  const veracity = note.veracity ?? veracityFromSource(source);
  const frontmatter =
    `---\n` +
    `name: ${safeTitle}\n` +
    `description: ${safeDescription}\n` +
    (note.type ? `type: ${note.type.trim()}\n` : '') +
    `veracity: ${veracity}\n` +
    `trustTier: ${trustTier}\n` +
    `updated: ${new Date().toISOString()}\n` +
    `---\n\n`;
  const tmpPath = `${targetPath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await fs.writeFile(tmpPath, `${frontmatter}${safeContent}\n`, 'utf-8');
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
  await rebuildMemoryIndex(root);
  return true;
}

/** 删除指定记忆文件（防穿越校验；仅限记忆目录内），返回实际删除数 */
export async function forgetMemoryFiles(
  memoryDir: string,
  names: string[],
): Promise<number> {
  let deleted = 0;
  for (const name of names) {
    const normalized = name.replace(/\\/g, '/');
    if (normalized.includes('..')) {
      continue;
    }
    const target = path.resolve(memoryDir, normalized);
    const dirWithSep = memoryDir.endsWith(path.sep) ? memoryDir : memoryDir + path.sep;
    if (target !== memoryDir && !target.startsWith(dirWithSep)) {
      continue;
    }
    try {
      await fs.rm(target, { force: true });
      deleted += 1;
    } catch {
      continue;
    }
  }
  if (deleted > 0) {
    const headers = await scanMemoryTopicFiles(memoryDir);
    await fs.writeFile(
      path.join(memoryDir, MEMORY_ENTRYPOINT_NAME),
      buildMemoryEntrypoint(headers),
      'utf-8',
    );
    // info 删除可能移除了 type=user 记忆，同步重建用户画像避免残留陈旧内容
    await rebuildUserProfileFromDir(memoryDir);
  }
  return deleted;
}

/** 按 memoryDir 聚合 type=user 记忆写 USER.md（供 root 级入口与 forget 复用） */
async function rebuildUserProfileFromDir(memoryDir: string): Promise<void> {
  const headers = await scanMemoryTopicFiles(memoryDir);
  const userMems = headers.filter((h) => h.type === 'user');
  const lines: string[] = [];
  if (userMems.length === 0) {
    lines.push('# 用户画像', '', '（暂无用户级记忆；随对话自动积累。）', '');
  } else {
    lines.push('# 用户画像', '', '由用户级记忆自动聚合生成，请勿手工编辑。', '');
    for (const mem of userMems) {
      const title = mem.title?.trim() || mem.filename;
      lines.push(`- [${title}](${mem.filename.replace(/\\/g, '/')}) - ${mem.description?.trim() || ''}`);
    }
    lines.push('');
  }
  await fs.writeFile(
    path.join(memoryDir, 'USER.md'),
    lines.join('\n'),
    'utf-8',
  );
}

/** 聚合 type=user 记忆重建 USER.md 用户画像（无 user 记忆时写空态说明） */
export async function rebuildUserProfile(root: string): Promise<void> {
  await rebuildUserProfileFromDir(path.join(root, MEMORY_DIR));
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
    // info 编码嗅探解码（采用 read_file）：GBK/UTF-16 记忆文件不再被 utf-8 硬读读坏
    const buf = await fs.readFile(target);
    return decodeTextBuffer(buf).text;
  } catch {
    return null;
  }
}

/** 索引注入行数上限 */
const ENTRYPOINT_MAX_LINES = 200;

/** 索引注入字节上限 */
const ENTRYPOINT_MAX_BYTES = 25 * 1024;

/**
 * 索引注入截断保护（200 行 / 25KB；截断附警告行，UTF-8 边界安全，memdir 语义）
 */
export function truncateEntrypointContent(
  content: string,
  input?: { maxLines?: number; maxBytes?: number },
): string {
  const maxLines = input?.maxLines ?? ENTRYPOINT_MAX_LINES;
  const maxBytes = input?.maxBytes ?? ENTRYPOINT_MAX_BYTES;
  const lines = content.split('\n');
  let out = lines.slice(0, maxLines).join('\n');
  if (lines.length > maxLines) {
    out += `\n…（索引超过 ${maxLines} 行已截断，仅展示最近条目）`;
  }
  if (Buffer.byteLength(out, 'utf8') > maxBytes) {
    const buf = Buffer.from(out, 'utf8');
    let end = maxBytes;
    // info 回退到最近完整 UTF-8 字符边界（跳过多字节序列中间的尾字节）
    while (end > 0 && (buf[end] & 0xc0) === 0x80) {
      end -= 1;
    }
    out = `${buf.subarray(0, end).toString('utf8')}\n…（索引超过 ${Math.round(maxBytes / 1024)}KB 已截断）`;
  }
  return out;
}

/**
 * 记忆使用教学（注入系统提示与子代理记忆块；：
 * 类型语义 + 禁止保存 + 两步保存法 + 使用时机，防模型写入不合规格式破坏索引/画像管线）
 */
export const MEMORY_USAGE_GUIDE = [
  '【持久记忆使用指南】',
  '## 记忆类型（type 五选一）',
  '- user：用户与你的协作偏好（稳定、跨会话有效）',
  '- feedback：反复出现、应继续或避免的行为要求',
  '- project：本项目的关键决策、架构、约定与约束',
  '- reference：可复用的事实、路径、命令与坑点',
  '- session：已完成对话或复杂任务的高层摘要（跨会话回忆）',
  '',
  '## 禁止保存',
  '- 密钥、token、密码等敏感凭据；',
  '- 会话临时细节或仅凭当前代码库即可推断的信息；',
  '- 既有记忆可更新时禁止新建近似重复文件。',
  '',
  '## 保存方法（两步）',
  '1. 用 write_file 将记忆写到 .yuna/memory/ 下独立的 .md 文件，frontmatter 格式：',
  '   ---',
  '   name: 记忆标题',
  '   description: 一句话概括本记忆内容',
  '   type: project',
  '   ---',
  '2. 把该文件以 `- [标题](文件名) - 一句话说明` 追加到 .yuna/memory/MEMORY.md 索引末尾。',
  '   MEMORY.md 是索引而非记忆本体：每条一行，超过 200 行会被截断，细节一律写进主题文件。',
  '',
  '## 何时使用记忆',
  '- 先读 MEMORY.md 索引定向，任务明确相关时再读取对应主题文件；',
  '- 记忆过期时更新原文件，优先更新而非新建；一文件一主题，避免按时间流水堆放。',
].join('\n');
