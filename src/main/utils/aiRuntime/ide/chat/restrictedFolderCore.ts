/**
 * restrictedFolderCore — 受限目录命中判定纯核心（洋葱圈 Core 层）
 * ：把配置条目（支持 ~ 展开与相对 cwd 解析）归一为目录键（symlink 解析 + Windows 大小写折叠），
 * 按工具形态抽取命中主体：read/write/edit 取目标路径（单层）、grep/glob 取搜索根（递归）、
 * bash/MCP 等无路径工具按 cwd 判定；目录覆盖自身及全部下级，兄弟前缀不误配。
 * realpath 为唯一 IO（键归一必需），无事件，便于单测；审批门（agentApprovalCore）以此做命中判定。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** 受限目录命中主体（绝对路径 + 是否递归搜索） */
interface RestrictionSubject {
  path: string;
  recursive: boolean;
}

/** 解析后的受限目录（key 用于比对，label 用于提示展示） */
interface ResolvedRestrictedFolder {
  key: string;
  label: string;
}

/** 受限目录命中判定入参 */
export interface RestrictedFolderCheckInput {
  /** 受限目录配置条目（支持 ~ 前缀；相对条目按 cwd 解析） */
  folders: readonly unknown[];
  /** 工具名 */
  toolName: string;
  /** 工具入参 */
  args: Record<string, unknown>;
  /** 会话工作目录（相对条目与相对工具参数的解析基准） */
  cwd?: string;
}

/** 递归搜索类工具（搜索根为递归主体） */
const SEARCH_TOOL_NAMES: ReadonlySet<string> = new Set([
  'grep',
  'Grep',
  'glob',
  'Glob',
  'searchInFiles',
  'searchInFilesRg',
]);

/** 写入类工具（目标路径主体） */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'write_file',
  'Write',
  'writeFile',
  'appendFile',
  'createDirectories',
  'downloadFile',
  'movePath',
  'copyPath',
  'deletePath',
  'installCli',
  // info 文件生命周期工具：删除/移动/复制/建目录（snake_case 注册名）
  'delete_path',
  'move_path',
  'copy_path',
  'create_directory',
]);

/** 编辑类工具（目标路径主体） */
const EDIT_TOOL_NAMES: ReadonlySet<string> = new Set(['edit_file', 'Edit']);

/** 读取与列目录类工具（目标路径主体，单层判定） */
const READ_TOOL_NAMES: ReadonlySet<string> = new Set([
  'read_file',
  'Read',
  'readFile',
  'listDirectory',
  'checkPathExists',
]);

/** 带路径工具全集（未收录工具按无路径语义走 cwd 主体） */
const PATH_BEARING_TOOL_NAMES: ReadonlySet<string> = new Set([
  ...READ_TOOL_NAMES,
  ...WRITE_TOOL_NAMES,
  ...EDIT_TOOL_NAMES,
  ...SEARCH_TOOL_NAMES,
]);

/** 文件路径类参数字段（write/edit/read 通用，含 move/copy 的源与目标） */
const FILE_PATH_ARG_KEYS: readonly string[] = [
  'file_path',
  'path',
  'relPath',
  'rel_path',
  'source',
  'destination',
  // info move_path/copy_path 的源与目标字段
  'from',
  'to',
];

/** 搜索根类参数字段 */
const SEARCH_PATH_ARG_KEYS: readonly string[] = ['path', 'directory', 'dir', 'scope'];

/** 非本地寻址（URL 形态）不产生路径主体 */
const NON_LOCAL_TARGET_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

/** ~ 前缀展开（仅裸 ~ 与 ~/、~\ 形态；~user 视为字面路径不做展开） */
export function expandTildePath(input: string, home: string = os.homedir()): string {
  if (input === '~') {
    return home;
  }
  if (input.startsWith('~/') || input.startsWith('~\\')) {
    return path.join(home, input.slice(2));
  }
  return input;
}

/** 解析最深已存在祖先的 realpath，缺失尾部原样拼接（目标不存在时也可归一） */
function realpathThroughMissing(target: string): string {
  let current = path.resolve(target);
  const tail: string[] = [];
  for (;;) {
    try {
      const resolved = fs.realpathSync(current);
      return tail.length > 0 ? path.join(resolved, ...tail.reverse()) : resolved;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return path.resolve(target);
      }
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

/** 目录键归一：symlink 解析 + Windows 大小写折叠（两侧同规则，键相等即同目录） */
function folderKeyForPath(target: string): string {
  const resolved = realpathThroughMissing(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** candidate 是否为 root 自身或其下级（键域内比较，兄弟前缀天然不误配） */
function isPathWithinFolder(rootKey: string, candidateKey: string): boolean {
  const relative = path.relative(rootKey, candidateKey);
  if (relative === '') {
    return true;
  }
  // info `..name` 是下级不是逃逸：仅 `..` 段开头才离开 root
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

/** 收集入参中的字符串路径字段值（去空 trim） */
function collectPathArgValues(args: Record<string, unknown>, keys: readonly string[]): string[] {
  const values: string[] = [];
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim() !== '') {
      values.push(value.trim());
    }
  }
  return values;
}

/** 参数路径解析为绝对路径主体（相对参数对 cwd；URL 形态与无 cwd 跳过） */
function toAbsoluteSubjects(
  raws: readonly string[],
  cwd: string | undefined,
  recursive: boolean,
): RestrictionSubject[] {
  const subjects: RestrictionSubject[] = [];
  for (const raw of raws) {
    if (NON_LOCAL_TARGET_PATTERN.test(raw)) {
      continue;
    }
    let absolute: string | undefined;
    if (path.isAbsolute(raw)) {
      absolute = path.resolve(raw);
    } else if (cwd !== undefined) {
      absolute = path.resolve(cwd, raw);
    }
    if (absolute !== undefined) {
      subjects.push({ path: absolute, recursive });
    }
  }
  return subjects;
}

/** 按工具形态抽取命中主体（带路径工具未携带可用路径时退化为 cwd 主体） */
function resolveRestrictionSubjects(
  toolName: string,
  args: Record<string, unknown>,
  cwd: string | undefined,
): RestrictionSubject[] {
  if (PATH_BEARING_TOOL_NAMES.has(toolName)) {
    const recursive = SEARCH_TOOL_NAMES.has(toolName);
    const keys = recursive ? SEARCH_PATH_ARG_KEYS : FILE_PATH_ARG_KEYS;
    const subjects = toAbsoluteSubjects(collectPathArgValues(args, keys), cwd, recursive);
    if (subjects.length > 0) {
      return subjects;
    }
  }
  if (cwd === undefined) {
    return [];
  }
  return [{ path: cwd, recursive: false }];
}

/**
 * 受限目录命中判定：命中返回提示原因，未命中返回 undefined。
 * 配置条目 ~ 展开后按 cwd（缺省进程 cwd）取绝对路径；键比对含 symlink 解析与
 * Windows 大小写折叠；递归搜索根在受限目录上方同样命中（会读入受限内容），
 * 单层列父目录不命中。
 */
export function findRestrictedFolderReason(input: RestrictedFolderCheckInput): string | undefined {
  const base = input.cwd ?? process.cwd();
  const folders: ResolvedRestrictedFolder[] = [];
  for (const entry of input.folders) {
    if (typeof entry !== 'string' || entry.trim() === '') {
      continue;
    }
    const label = path.resolve(base, expandTildePath(entry.trim()));
    folders.push({ key: folderKeyForPath(label), label });
  }
  if (folders.length === 0) {
    return undefined;
  }
  for (const subject of resolveRestrictionSubjects(input.toolName, input.args, input.cwd)) {
    const subjectKey = folderKeyForPath(subject.path);
    for (const folder of folders) {
      if (
        isPathWithinFolder(folder.key, subjectKey) ||
        (subject.recursive && isPathWithinFolder(subjectKey, folder.key))
      ) {
        return `受限目录：${folder.label}`;
      }
    }
  }
  return undefined;
}
