/**
 * archiveReadCore — 归档成员读取纯核心
 * 负责成员路径安全判定、成员选择、大小预算与文本渲染；
 * 不执行任何文件系统或解压 IO，zip/tar 解析由服务层完成。
 *
 * 安全口径：成员名一律归一为 POSIX 相对路径，拒绝绝对路径、盘符路径、
 * UNC 路径与任意 `..` 段；读取过程不落盘，仅做单成员内容回传。
 */

import {
  mediaReadFailure,
  type ArchiveFormat,
  type ArchiveMember,
  type MediaReadResult,
} from './mediaReadCoreTypes';

/** 单次清单最多展示的成员数 */
export const ARCHIVE_MAX_MEMBERS = 2000;

/** 单成员解压后字节上限（文本回传预算） */
export const ARCHIVE_MAX_MEMBER_BYTES = 2 * 1024 * 1024;

/** 单成员压缩后字节上限（避免为读取单个成员加载过大压缩块） */
export const ARCHIVE_MAX_COMPRESSED_MEMBER_BYTES = 32 * 1024 * 1024;

/** 归档文件本身字节上限 */
export const ARCHIVE_MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;

/** 归档清单输出字符上限 */
export const ARCHIVE_MAX_LIST_CHARS = 20_000;

/** 归档成员文本输出字符上限 */
export const ARCHIVE_MAX_MEMBER_CHARS = 50_000;

/** 成员名展示建议上限 */
const MEMBER_SUGGESTION_COUNT = 10;

/**
 * 归一成员路径为 POSIX 相对路径。
 * 返回 null 表示成员名不安全（绝对路径、盘符、UNC、`..`、NUL 或空名）。
 */
export function normalizeArchiveMemberName(raw: string): string | null {
  if (!raw || raw.includes('\0')) {
    return null;
  }
  const normalized = raw.replace(/\\/g, '/');
  if (normalized.startsWith('/')) {
    return null;
  }
  // Windows 盘符绝对路径与 UNC 路径均拒绝
  if (/^[A-Za-z]:\//.test(normalized) || normalized.startsWith('//')) {
    return null;
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..')) {
    return null;
  }
  const cleaned = segments.filter((segment) => segment !== '' && segment !== '.').join('/');
  return cleaned.length > 0 ? cleaned : null;
}

/** 过滤出路径安全且非目录的成员（保留原始顺序） */
function safeFileMembers(members: readonly ArchiveMember[]): ArchiveMember[] {
  const result: ArchiveMember[] = [];
  for (const member of members) {
    if (member.isDirectory) {
      continue;
    }
    if (normalizeArchiveMemberName(member.name) === null) {
      continue;
    }
    result.push(member);
  }
  return result;
}

/** 构造成员候选提示（最多 N 条） */
function memberSuggestions(members: readonly ArchiveMember[]): string {
  const names = members.slice(0, MEMBER_SUGGESTION_COUNT).map((member) => member.name);
  const more = members.length > names.length ? ` … (+${members.length - names.length})` : '';
  return names.length > 0 ? `可用成员: ${names.join(', ')}${more}` : '归档中没有可读取的文本成员';
}

/**
 * 按成员名选择目标。
 * 优先精确匹配归一后的完整路径；未命中时允许唯一 basename 匹配，
 * 多义 basename 明确报错并列出候选。
 */
export function selectArchiveMember(
  members: readonly ArchiveMember[],
  selector: string,
): MediaReadResult<ArchiveMember> {
  const normalized = normalizeArchiveMemberName(selector);
  if (normalized === null) {
    return mediaReadFailure(
      'unsafe_member',
      `归档成员路径不安全，已拒绝: ${selector}（禁止绝对路径、盘符路径、UNC 与 .. 段）`,
    );
  }
  const safeMembers = safeFileMembers(members);
  const exact = safeMembers.find((member) => member.name === normalized);
  if (exact) {
    return { ok: true, value: exact };
  }
  const directory = members.find(
    (member) =>
      member.isDirectory && member.name.replace(/\/+$/, '') === normalized,
  );
  if (directory) {
    return mediaReadFailure('member_not_found', `归档成员是目录而不是文件: ${normalized}`);
  }
  const basenameMatches = safeMembers.filter((member) => member.name.endsWith(`/${normalized}`));
  if (basenameMatches.length === 1) {
    return { ok: true, value: basenameMatches[0] };
  }
  if (basenameMatches.length > 1) {
    return mediaReadFailure(
      'member_not_found',
      `成员名不唯一: ${normalized}；请使用完整路径。${memberSuggestions(basenameMatches)}`,
    );
  }
  return mediaReadFailure(
    'member_not_found',
    `归档中找不到成员: ${normalized}。${memberSuggestions(safeMembers)}`,
  );
}

/** 判定缓冲是否按二进制处理（前 8KB 含 NUL 字节即视为二进制） */
export function isBinaryBuffer(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 8192);
  return sample.includes(0);
}

/** 人类可读字节数 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

/** 清单渲染入参 */
export interface ArchiveMemberListRenderInput {
  /** 归档展示名 */
  archiveName: string;
  /** 归档格式 */
  format: ArchiveFormat;
  /** 原始成员列表 */
  members: readonly ArchiveMember[];
  /** 是否因成员数上限发生截断 */
  truncated: boolean;
}

/** 渲染归档成员清单（安全成员才列出，超字符预算截断） */
export function renderArchiveMemberList(input: ArchiveMemberListRenderInput): string {
  const safeMembers = safeFileMembers(input.members);
  const directories = input.members.filter(
    (member) => member.isDirectory && normalizeArchiveMemberName(member.name) !== null,
  );
  const totalBytes = safeMembers.reduce((sum, member) => sum + Math.max(0, member.size), 0);
  const lines: string[] = [
    `Archive: ${input.archiveName} (${input.format}, ${safeMembers.length} files, ${formatByteSize(totalBytes)})`,
  ];
  let used = lines[0].length;
  let shown = 0;
  for (const member of input.members) {
    if (normalizeArchiveMemberName(member.name) === null) {
      continue;
    }
    const line = `  ${formatByteSize(member.size).padStart(9)}  ${member.name}${member.isDirectory ? '/' : ''}`;
    if (used + line.length + 1 > ARCHIVE_MAX_LIST_CHARS) {
      lines.push(`  … 清单已截断，仅展示前 ${shown} 条`);
      break;
    }
    lines.push(line);
    used += line.length + 1;
    shown += 1;
  }
  const unsafeCount = input.members.filter(
    (member) => normalizeArchiveMemberName(member.name) === null,
  ).length;
  if (unsafeCount > 0) {
    lines.push(`  [已跳过 ${unsafeCount} 个不安全路径成员]`);
  }
  if (directories.length > 0) {
    lines.push(`  [包含 ${directories.length} 个目录成员]`);
  }
  if (input.truncated) {
    lines.push(`  [归档成员数超过展示上限 ${ARCHIVE_MAX_MEMBERS}，清单已截断]`);
  }
  lines.push('提示：使用 <归档路径>:<成员路径> 读取单个成员。');
  return lines.join('\n');
}

/** 成员文本渲染入参 */
export interface ArchiveMemberTextRenderInput {
  /** 归档展示名 */
  archiveName: string;
  /** 成员路径 */
  memberName: string;
  /** 文本内容 */
  text: string;
  /** 实际字节数 */
  bytes: number;
  /** 是否按字符预算截断 */
  truncated: boolean;
}

/** 渲染成员文本（附来源与截断说明） */
export function renderArchiveMemberText(input: ArchiveMemberTextRenderInput): string {
  const header = `Archive member: ${input.archiveName}:${input.memberName} (${formatByteSize(input.bytes)})`;
  const notice = input.truncated
    ? `  [内容已截断，仅展示前 ${ARCHIVE_MAX_MEMBER_CHARS} 字符]`
    : '';
  return [header, notice, input.text].filter((item) => item.length > 0).join('\n');
}

/** 渲染二进制成员提示（不做伪文本解码） */
export function renderArchiveBinaryNotice(input: {
  archiveName: string;
  memberName: string;
  bytes: number;
}): string {
  return (
    `Archive member: ${input.archiveName}:${input.memberName} (${formatByteSize(input.bytes)})\n` +
    '[binary member] 该成员包含二进制数据，未按文本解码。' +
    '如需查看，请先用外部工具导出为文件后使用对应二进制读取能力。'
  );
}
