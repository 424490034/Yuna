// info 文件系统路径安全校验
// info 路径安全检查：防止符号链接逃逸与目录穿越

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// info 是否为 Windows 平台
const isWin = process.platform === 'win32';

// info 展开家目录(~ → os.homedir)
export function expandHome(filepath: string): string {
  if (filepath.startsWith('~/') || filepath === '~') {
    return path.join(os.homedir(), filepath.slice(1));
  }
  return filepath;
}

// info 规范化路径
export function normalizePath(p: string): string {
  return path.normalize(p);
}

// info 统一路径比较形式(Windows 大小写不敏感)
function normalizeForComparison(filePath: string): string {
  const normalized = normalizePath(path.resolve(filePath));
  return isWin ? normalized.toLowerCase() : normalized;
}

// info 解析真实路径,不存在则回溯到最近存在的祖先(解符号链接防逃逸)
async function resolveRealOrNearestExistingPath(targetPath: string): Promise<string> {
  try {
    return normalizePath(await fs.realpath(targetPath));
  } catch {
    let currentPath = path.dirname(targetPath);
    // info 回溯到首个存在的祖先目录(终止条件:到达根目录 parentPath === currentPath)
    let parentPath = path.dirname(currentPath);
    while (parentPath !== currentPath) {
      try {
        const realCurrentPath = await fs.realpath(currentPath);
        const relativeSuffix = path.relative(currentPath, targetPath);
        return normalizePath(path.join(realCurrentPath, relativeSuffix));
      } catch {
        currentPath = parentPath;
        parentPath = path.dirname(currentPath);
      }
    }
    return normalizePath(targetPath);
  }
}

// info 判断目标路径是否在根目录内(含根目录本身)
function isPathWithinRoot(targetPath: string, rootPath: string): boolean {
  const normalizedTarget = normalizeForComparison(targetPath);
  const normalizedRoot = normalizeForComparison(rootPath);
  if (normalizedTarget === normalizedRoot) {
    return true;
  }
  // info 统一分隔符为 / 后做前缀判定(避免 Windows \ 与 / 混用绕过)
  const target = normalizedTarget.split(/[\\/]/).join('/');
  // info 去掉根目录尾部重复分隔符再补一个 /，否则 C:\ 会拼成 c:// 导致盘符根目录判定恒失败
  const root = `${normalizedRoot.split(/[\\/]/).join('/').replace(/\/+$/, '')}/`;
  return target.startsWith(root);
}

// info 安全校验:解析并确认路径在允许根目录之一内,否则抛错
export async function validatePath(
  requestedPath: string,
  allowedRoots: string[],
): Promise<string> {
  // info 必须提供绝对路径(相对路径会以主进程 cwd 拼接,位置不可控)
  const expandedPath = expandHome(requestedPath);
  if (!path.isAbsolute(expandedPath)) {
    throw new Error(`必须提供绝对路径: ${requestedPath}`);
  }

  if (allowedRoots.length === 0) {
    throw new Error('未配置允许访问的目录,请在内置设置中配置 filesystem 允许目录');
  }

  const absolute = path.resolve(expandedPath);
  const resolvedPath = await resolveRealOrNearestExistingPath(absolute);

  // info 逐个允许根目录检查
  for (const root of allowedRoots) {
    const expandedRoot = expandHome(root);
    const resolvedRoot = await resolveRealOrNearestExistingPath(path.resolve(expandedRoot));
    if (isPathWithinRoot(resolvedPath, resolvedRoot)) {
      return resolvedPath;
    }
  }

  // info 拒绝时列出允许目录（截断展示），让模型可自行纠正路径
  const rootsPreview =
    allowedRoots.length > 8
      ? `${allowedRoots.slice(0, 8).join(', ')} 等 ${allowedRoots.length} 个目录`
      : allowedRoots.join(', ');
  throw new Error(
    `访问被拒绝:路径不在允许的目录内: ${requestedPath}（允许目录: ${rootsPreview}）`,
  );
}

