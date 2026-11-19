/**
 * proToolWorkspacePathCore — 专业工具工作区路径解析
 *
 * 将相对或绝对候选路径约束在工作区内部，并校验真实符号链接目标。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 路径错误码 */
export type ProToolWorkspacePathErrorCode = 'invalid-path' | 'path-escape';

/** 路径错误 */
export class ProToolWorkspacePathError extends Error {
  /** 错误码 */
  readonly code: ProToolWorkspacePathErrorCode;

  /** 创建路径错误 */
  constructor(code: ProToolWorkspacePathErrorCode, message: string) {
    super(message);
    this.name = 'ProToolWorkspacePathError';
    this.code = code;
  }
}

/** 路径解析选项 */
export interface ProToolWorkspacePathOptions {
  /** 工作区目录 */
  workspaceDir: string;
  /** 工作区相对路径或工作区内绝对路径 */
  filePath: string;
  /** 错误信息中的字段名 */
  label?: string;
}

/** 路径解析结果 */
export interface ProToolWorkspacePathResolution {
  /** 工作区绝对路径 */
  workspaceDir: string;
  /** 目标绝对路径 */
  filePath: string;
  /** 目标相对工作区的路径 */
  relativePath: string;
}

/** 判断文本是否含控制字符 */
function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

/** 判断两个路径是否指向同一位置 */
function isSamePath(left: string, right: string): boolean {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** 判断候选路径是否位于根目录内部 */
function isInsideRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** 读取非空路径文本 */
function readPathText(value: string, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ProToolWorkspacePathError('invalid-path', `${field}不能为空`);
  }
  const trimmed = value.trim();
  if (trimmed.includes('\0') || hasControlCharacter(trimmed)) {
    throw new ProToolWorkspacePathError('invalid-path', `${field}包含非法字符`);
  }
  return trimmed;
}

/** 解析最接近目标的真实路径 */
function resolveRealTarget(candidate: string): string {
  /** 尚未创建的路径片段 */
  const missing: string[] = [];
  /** 当前查找的祖先路径 */
  let ancestor = candidate;
  while (!fs.existsSync(ancestor)) {
    /** 父目录 */
    const parent = path.dirname(ancestor);
    if (parent === ancestor) {
      break;
    }
    missing.unshift(path.basename(ancestor));
    ancestor = parent;
  }
  try {
    /** 祖先真实路径 */
    const realAncestor = fs.realpathSync(ancestor);
    return path.resolve(realAncestor, ...missing);
  } catch {
    throw new ProToolWorkspacePathError('invalid-path', `目标路径无法解析: ${candidate}`);
  }
}

/** 解析并校验工作区路径 */
export function resolveProToolWorkspacePath(
  options: ProToolWorkspacePathOptions,
): ProToolWorkspacePathResolution {
  /** 错误信息字段名 */
  const label = options.label ?? '目标路径';
  /** 工作区绝对路径 */
  const workspaceDir = path.resolve(readPathText(options.workspaceDir, '工作区目录'));
  /** 校验后的候选路径文本 */
  const rawPath = readPathText(options.filePath, label);
  /** 候选绝对路径 */
  const candidate = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(workspaceDir, rawPath);
  if (isSamePath(candidate, workspaceDir)) {
    throw new ProToolWorkspacePathError('invalid-path', `${label}不能是工作区目录本身`);
  }
  if (!isInsideRoot(workspaceDir, candidate)) {
    throw new ProToolWorkspacePathError('path-escape', `${label}逃逸工作区: ${candidate}`);
  }
  /** 工作区真实路径 */
  let realWorkspace: string;
  try {
    realWorkspace = fs.realpathSync(workspaceDir);
  } catch {
    // info 工作区尚不存在时仅保留词法约束，后续写入会创建目录
    return { workspaceDir, filePath: candidate, relativePath: path.relative(workspaceDir, candidate) };
  }
  /** 目标真实路径 */
  const realTarget = resolveRealTarget(candidate);
  if (realTarget === realWorkspace || !isInsideRoot(realWorkspace, realTarget)) {
    throw new ProToolWorkspacePathError('path-escape', `${label}逃逸真实工作区: ${realTarget}`);
  }
  return { workspaceDir, filePath: candidate, relativePath: path.relative(workspaceDir, candidate) };
}
