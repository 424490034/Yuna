/**
 * restrictedFolderArgsCore — 受限目录工具入参路径抽取
 *
 * 统一抽取工具自报的目标路径与调用工作目录：路径字段支持单值与数组两种形态，
 * 相对路径按工具自报工作目录（args.cwd）解析，缺省回落到会话工作目录。
 * URL 形态不产生本地路径主体。纯函数，无 IO，便于单测。
 */

import * as path from 'node:path';

/** 受限目录命中主体（绝对路径 + 是否递归搜索） */
export interface RestrictionSubject {
  /** 绝对路径 */
  path: string;
  /** 是否递归搜索（会读入下级内容） */
  recursive: boolean;
}

/** 工作目录类参数键（工具自报调用目录，覆盖会话工作目录） */
export const CWD_ARG_KEYS: readonly string[] = ['cwd', 'workdir', 'workingDirectory', 'working_dir'];

/** 文件路径类参数字段（write/edit/read 通用，含 move/copy 的源与目标及附加路径数组） */
export const FILE_PATH_ARG_KEYS: readonly string[] = [
  'file_path',
  'path',
  'relPath',
  'rel_path',
  'filePath',
  'filepath',
  'absolutePath',
  'absPath',
  'relativePath',
  'dirPath',
  'directory',
  'source',
  'destination',
  // info move_path/copy_path 的源与目标字段
  'from',
  'to',
  // info 工具自报附加路径（多目标/多文件形态）
  'paths',
  'files',
  'filePaths',
  'targets',
];

/** 搜索根类参数字段（含多根数组形态） */
export const SEARCH_PATH_ARG_KEYS: readonly string[] = [
  'path',
  'directory',
  'dir',
  'scope',
  'roots',
  'paths',
  'files',
  'targets',
];

/** 非本地寻址（URL 形态）不产生路径主体 */
const NON_LOCAL_TARGET_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

/** 是否为非本地寻址（URL 形态） */
export function isNonLocalTarget(raw: string): boolean {
  return NON_LOCAL_TARGET_PATTERN.test(raw);
}

/** 递归收集字符串路径值（支持工具自报的数组形态附加路径） */
function pushStringPaths(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed !== '') {
      out.push(trimmed);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      pushStringPaths(item, out);
    }
  }
}

/** 收集入参中的字符串路径字段值（单值与数组统一展开，去空 trim） */
export function collectPathArgValues(
  args: Record<string, unknown>,
  keys: readonly string[],
): string[] {
  const values: string[] = [];
  for (const key of keys) {
    pushStringPaths(args[key], values);
  }
  return values;
}

/**
 * 解析工具自报工作目录：相对路径按会话 cwd 解析，URL 形态忽略。
 * 未携带 args.cwd 时返回 undefined（调用方回落到会话工作目录）。
 */
export function resolveEffectiveWorkingCwd(
  args: Record<string, unknown>,
  cwd: string | undefined,
): string | undefined {
  const base = cwd ?? process.cwd();
  for (const key of CWD_ARG_KEYS) {
    const value = args[key];
    if (typeof value !== 'string') {
      continue;
    }
    const trimmed = value.trim();
    if (trimmed === '' || isNonLocalTarget(trimmed)) {
      continue;
    }
    return path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(base, trimmed);
  }
  return undefined;
}

/**
 * 参数路径解析为绝对路径主体：相对参数对 workingCwd 解析；
 * URL 形态与无解析基准的路径跳过。
 */
export function toAbsoluteSubjects(
  raws: readonly string[],
  workingCwd: string | undefined,
  recursive: boolean,
): RestrictionSubject[] {
  const subjects: RestrictionSubject[] = [];
  for (const raw of raws) {
    if (isNonLocalTarget(raw)) {
      continue;
    }
    let absolute: string | undefined;
    if (path.isAbsolute(raw)) {
      absolute = path.resolve(raw);
    } else if (workingCwd !== undefined) {
      absolute = path.resolve(workingCwd, raw);
    }
    if (absolute !== undefined) {
      subjects.push({ path: absolute, recursive });
    }
  }
  return subjects;
}
