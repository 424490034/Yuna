/**
 * fileLifecycleCore — 文件生命周期工具的路径守卫、写守卫与目录分页纯核心。
 *
 * 目标：把「读后写」门禁、工作区越界与计划保护判定、目录列表分页过滤等
 * 纯决策逻辑从服务层抽离，便于单测覆盖与后续工具集成复用。
 * 全部为纯函数：不做 IO，不依赖 fs；路径判定仅在输入字符串层面完成。
 */

import * as path from 'path';

import { normalizeMsysDrivePath } from './msysPathCore';

/** 文件工具错误类别 */
export type FileToolErrorKind =
  | 'read_required'
  | 'outside_workspace'
  | 'plan_protected'
  | 'not_found'
  | 'not_a_file'
  | 'not_a_directory'
  | 'already_exists'
  | 'invalid_path'
  | 'recursive_required'
  | 'approval_denied'
  | 'unsupported';

/** 统一的失败结果结构 */
export interface FileToolError {
  ok: false;
  /** 错误类别 */
  errorKind: FileToolErrorKind;
  /** 面向模型/用户的错误说明 */
  message: string;
}

/** 统一的成功结果结构 */
export interface FileToolSuccess<T> {
  ok: true;
  /** 成功携带的值 */
  value: T;
}

/** 文件工具统一结果类型 */
export type FileToolResult<T> = FileToolSuccess<T> | FileToolError;

/** 构造失败结果 */
export function fileToolError(kind: FileToolErrorKind, message: string): FileToolError {
  return { ok: false, errorKind: kind, message };
}

/**
 * 格式化错误为单行文本：包含 errorKind 与 message，
 * 供工具结果文本直接使用（模型可按 errorKind 分支处理）。
 */
export function formatFileToolError(error: FileToolError): string {
  return `error ${error.errorKind}: ${error.message}`;
}

/** 写守卫输入：目标现状与已读版本观测 */
export interface WriteGuardInput {
  /** 目标路径当前是否已存在文件 */
  targetExists: boolean;
  /** 工具是否读到过目标当前版本内容 */
  seenCurrentVersion: boolean;
  /** 是否按新建文件语义发起（目标不存在） */
  isNewFile?: boolean;
}

/** 写守卫结果：是否要求先读 */
export interface WriteGuardValue {
  /** true 表示必须先 read_file 目标当前版本再写 */
  requiresRead: boolean;
}

/**
 * 既有文件未读当前版本 -> read_required；
 * 新建文件或已读当前版本 -> ok（requiresRead=false）。
 */
export function evaluateWriteGuard(input: WriteGuardInput): FileToolResult<WriteGuardValue> {
  // 新建语义：目标不存在，直接放行
  if (input.isNewFile === true) {
    return { ok: true, value: { requiresRead: false } };
  }
  // 既有文件且未读到当前版本：必须先读
  if (input.targetExists && !input.seenCurrentVersion) {
    return fileToolError('read_required', 'target file exists but current version has not been read; read it before writing');
  }
  // 已读当前版本（或目标不存在且未声明新建）：放行
  return { ok: true, value: { requiresRead: false } };
}

/** 路径守卫输入 */
export interface PathGuardInput {
  /** 待校验的绝对路径 */
  absPath: string;
  /** 工作区主根 */
  workspaceRoot: string;
  /** 额外可写根（只读参考项目等） */
  writableExtraRoots?: string[];
  /** 计划保护根：命中即拒绝写入 */
  planGuardRoots?: string[];
}

/** 路径守卫结果 */
export interface PathGuardValue {
  /** 规范化后的绝对路径 */
  absPath: string;
  /** 相对所属根的路径，统一用 / 分隔 */
  relativePath: string;
}

/** 归一化路径用于比较：resolve 后在 Windows 上转小写 */
function normalizeComparablePath(input: string): string {
  // 先归一 MSYS 盘符别名（/c/x → C:/x），避免 resolve 落到当前盘符
  const resolved = path.resolve(normalizeMsysDrivePath(input) ?? input);
  // Windows 文件系统大小写不敏感，比较时转小写
  return path.sep === '\\' ? resolved.toLowerCase() : resolved;
}

/** 判断 candidate 是否位于 root 内（含 root 本身，边界以分隔符界定） */
function isPathInsideRoot(candidate: string, root: string): boolean {
  // 双方先归一化
  const candidateNorm = normalizeComparablePath(candidate);
  const rootNorm = normalizeComparablePath(root);
  // 根本身视为在内
  if (candidateNorm === rootNorm) {
    return true;
  }
  // 必须以「根 + 分隔符」为前缀，避免 D:/abc 误判在 D:/ab 内
  const rootWithSep = rootNorm.endsWith(path.sep) ? rootNorm : rootNorm + path.sep;
  return candidateNorm.startsWith(rootWithSep);
}

/** 相对路径统一 POSIX 分隔符输出 */
function toPosixRelative(rel: string): string {
  return rel.split(path.sep).join('/');
}

/** 计算相对所属根的 POSIX 相对路径（root 本身返回 '.'） */
function relativePathWithin(candidate: string, root: string): string {
  // 归一化后取相对路径
  const rel = path.relative(normalizeComparablePath(root), normalizeComparablePath(candidate));
  // 空串表示目标即根本身
  if (rel.length === 0) {
    return '.';
  }
  // 统一分隔符为 /
  return toPosixRelative(rel);
}

/**
 * 路径守卫：planGuardRoots 命中优先返回 plan_protected；
 * 不在主根与任意可写额外根内 -> outside_workspace；
 * 合法时返回规范化 absPath 与相对所属根的 POSIX relativePath。
 */
export function evaluatePathGuard(input: PathGuardInput): FileToolResult<PathGuardValue> {
  // 计划保护优先于可写性判定
  const planRoots = input.planGuardRoots ?? [];
  for (const root of planRoots) {
    // 命中任意计划保护根即拒绝
    if (isPathInsideRoot(input.absPath, root)) {
      return fileToolError('plan_protected', `path is protected by plan guard root: ${root}`);
    }
  }
  // 主根内直接合法
  if (isPathInsideRoot(input.absPath, input.workspaceRoot)) {
    return {
      ok: true,
      value: {
        absPath: path.resolve(normalizeMsysDrivePath(input.absPath) ?? input.absPath),
        relativePath: relativePathWithin(input.absPath, input.workspaceRoot),
      },
    };
  }
  // 额外可写根内合法，relativePath 相对该根
  const extraRoots = input.writableExtraRoots ?? [];
  for (const root of extraRoots) {
    if (isPathInsideRoot(input.absPath, root)) {
      return {
        ok: true,
        value: {
          absPath: path.resolve(normalizeMsysDrivePath(input.absPath) ?? input.absPath),
          relativePath: relativePathWithin(input.absPath, root),
        },
      };
    }
  }
  // 主根与全部额外根都不包含：越界
  return fileToolError('outside_workspace', `path is outside the workspace: ${input.absPath}`);
}

/** 目录列表条目 */
export interface ListDirEntry {
  /** 条目名称（不含路径） */
  name: string;
  /** 条目类型 */
  kind: 'file' | 'directory';
  /** 文件字节数（目录可缺省） */
  size?: number;
}

/** 目录分页选项 */
export interface ListDirOptions {
  /** 单页条目数上限，默认 200，最大 1000 */
  limit?: number;
  /** 起始偏移，默认 0 */
  offset?: number;
  /** 忽略规则：大小写不敏感的简单通配（* 与 ?） */
  ignore?: string[];
  /** 是否包含以 . 开头的隐藏条目，默认 false */
  includeHidden?: boolean;
}

/** 目录分页结果 */
export interface ListDirPage {
  /** 本页条目（已排序、已过滤） */
  entries: ListDirEntry[];
  /** 过滤后的总条目数 */
  total: number;
  /** 本页实际返回条数 */
  returned: number;
  /** 是否还有未返回条目 */
  truncated: boolean;
  /** 下一页起始偏移（仅还有下一段时提供） */
  nextOffset?: number;
}

/** 大小写不敏感的简单通配匹配（支持 * 与 ?） */
function matchesWildcard(name: string, pattern: string): boolean {
  // 全部转小写实现大小写不敏感
  const nameLower = name.toLowerCase();
  const patternLower = pattern.toLowerCase();
  // 逐段匹配：以 * 分割模式串，依次消费 name
  let nameIndex = 0;
  // 按固定分隔切分出字面量片段与分隔逻辑
  const segments = patternLower.split('*');
  for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
    // 当前字面量片段
    const segment = segments[segmentIndex];
    if (segment.length === 0) {
      // 空（首个/末尾 * 或连续 *）：不消耗 name
      continue;
    }
    // 非 * 串（无通配）需整体查找匹配
    const found = nameLower.indexOf(segment, nameIndex);
    // 含 ? 时需逐字符校验匹配位置，不能用 indexOf 一次判定
    if (segment.includes('?')) {
      // 逐字符尝试匹配：在 name 中寻找与该段（含 ? 占位）逐位相同的起点
      let matchStart = -1;
      for (let start = nameIndex; start + segment.length <= nameLower.length; start += 1) {
        // 假设 start 起能完整匹配
        let matched = true;
        for (let offset = 0; offset < segment.length; offset += 1) {
          // ? 匹配任意单字符，其余要求相等
          const patternChar = segment[offset];
          const nameChar = nameLower[start + offset];
          if (patternChar !== '?' && patternChar !== nameChar) {
            matched = false;
            break;
          }
        }
        // 找到首个可行起点即记录
        if (matched) {
          matchStart = start;
          break;
        }
      }
      // 无匹配起点：整体不匹配
      if (matchStart < 0) {
        return false;
      }
      // 消费到该段末尾
      nameIndex = matchStart + segment.length;
      continue;
    }
    // 纯字面量段：必须从当前消费位置起顺序命中
    if (found !== nameIndex) {
      // 首段（无前导 *）要求前缀逐字匹配；后续段要求紧邻上一段
      if (found < nameIndex) {
        return false;
      }
      // 存在前导 *（非首段或已消费通配）时允许跳过中间字符
      if (segmentIndex === 0 && segments.length > 1) {
        // 模式以 * 开头时首段可任意位置命中
        if (segments[0].length === 0) {
          // 理论不可达：空段已 continue
          return false;
        }
      }
      // 简化策略：非首段一律从命中处消费
      if (found < 0) {
        return false;
      }
      nameIndex = found + segment.length;
      continue;
    }
    // 精确顺延命中
    nameIndex = found + segment.length;
  }
  // 末段无 * 结尾时要求消费到 name 结束
  const lastSegment = segments[segments.length - 1];
  if (lastSegment.length > 0 && !patternLower.endsWith('*')) {
    // 必须完整消费到结尾
    if (nameIndex !== nameLower.length) {
      return false;
    }
  }
  return true;
}

/**
 * 目录分页：
 * - 目录优先，再按名称大小写不敏感排序；
 * - includeHidden=false 过滤 . 开头条目；
 * - ignore 大小写不敏感通配（* 与 ?），匹配条目名或相对名；
 * - limit 默认 200、上限 1000；offset 默认 0；
 * - truncated = returned < 过滤后总数；有下一段时给 nextOffset。
 * 不修改入参数组。
 */
export function paginateDirEntries(
  entries: readonly ListDirEntry[],
  options?: ListDirOptions,
): ListDirPage {
  // 归一 limit：默认 200，上限 1000，非法值回落默认
  const rawLimit = options?.limit;
  let limit = 200;
  if (typeof rawLimit === 'number' && Number.isFinite(rawLimit) && rawLimit > 0) {
    // 上限截断
    limit = Math.min(rawLimit, 1000);
  }
  // 归一 offset：默认 0，负值回落 0
  const rawOffset = options?.offset;
  let offset = 0;
  if (typeof rawOffset === 'number' && Number.isFinite(rawOffset) && rawOffset > 0) {
    offset = Math.floor(rawOffset);
  }
  // 归一 ignore：去空串，转小写用于匹配
  const ignorePatterns = (options?.ignore ?? [])
    .map((pattern) => pattern.trim())
    .filter((pattern) => pattern.length > 0);
  // 隐藏开关
  const includeHidden = options?.includeHidden === true;

  // 过滤：隐藏条目与 ignore 命中条目剔除（不改入参数组）
  const filtered = entries.filter((entry) => {
    // 隐藏条目：以 . 开头且未开启 includeHidden
    if (!includeHidden && entry.name.startsWith('.')) {
      return false;
    }
    // ignore：任一模式命中即剔除（匹配条目名）
    for (const pattern of ignorePatterns) {
      if (matchesWildcard(entry.name, pattern)) {
        return false;
      }
    }
    return true;
  });

  // 排序：目录优先，再按名称大小写不敏感升序；稳定副本排序，不动入参
  const sorted = [...filtered].sort((a, b) => {
    // 目录权重 0，文件权重 1
    const kindWeightA = a.kind === 'directory' ? 0 : 1;
    const kindWeightB = b.kind === 'directory' ? 0 : 1;
    // 类型不同：目录在前
    if (kindWeightA !== kindWeightB) {
      return kindWeightA - kindWeightB;
    }
    // 名称大小写不敏感比较
    const nameA = a.name.toLowerCase();
    const nameB = b.name.toLowerCase();
    if (nameA < nameB) {
      return -1;
    }
    if (nameA > nameB) {
      return 1;
    }
    // 名称相同：保持稳定（返回 0 由 sort 保序）
    return 0;
  });

  // 分页切片
  const pageEntries = sorted.slice(offset, offset + limit);
  // 过滤后总数
  const total = sorted.length;
  // 本页返回条数
  const returned = pageEntries.length;
  // 是否仍有未返回条目
  const truncated = offset + returned < total;
  // 仅仍有剩余时给出下一页偏移
  const nextOffset = truncated ? offset + returned : undefined;

  // 组装分页结果
  return { entries: pageEntries, total, returned, truncated, nextOffset };
}

/** 生成删除操作摘要文本 */
export function formatDeleteSummary(path: string, kind: 'file' | 'directory'): string {
  // 文件与目录分别措辞
  return kind === 'file'
    ? `deleted file: ${path}`
    : `deleted directory: ${path}`;
}

/** 生成移动操作摘要文本 */
export function formatMoveSummary(from: string, to: string): string {
  return `moved: ${from} -> ${to}`;
}

/** 生成复制操作摘要文本（可选附字节数） */
export function formatCopySummary(from: string, to: string, bytes?: number): string {
  // 带字节数时附加 size 说明
  return bytes === undefined
    ? `copied: ${from} -> ${to}`
    : `copied: ${from} -> ${to} (${bytes} bytes)`;
}

/** 生成建目录操作摘要文本 */
export function formatMkdirSummary(path: string): string {
  return `created directory: ${path}`;
}
