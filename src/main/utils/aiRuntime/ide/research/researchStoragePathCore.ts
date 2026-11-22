/**
 * Research 存储路径核心：项目目录内布局解析与路径逃逸防护。
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  RESEARCH_STORE_FILE,
  ResearchStorageError,
  type ResearchStorageLayout,
  type ResearchStorageOptions,
} from './researchStorageTypes';

/**
 * 判断候选路径是否位于根目录内部。
 * @param root 根目录
 * @param target 候选路径
 * @returns 是否在根目录内部（含根自身）
 */
function isInsideRoot(root: string, target: string): boolean {
  /** 相对路径 */
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * 校验状态文件名必须是纯文件名且不可逃逸。
 * @param fileName 文件名
 * @returns 校验后的文件名
 */
function assertSafeFileName(fileName: string): string {
  // info 空名、点目录、分隔符、绝对路径与空字符均拒绝
  if (
    fileName.length === 0 ||
    fileName === '.' ||
    fileName === '..' ||
    fileName.includes('\0') ||
    /[\\/]/.test(fileName) ||
    path.basename(fileName) !== fileName ||
    path.isAbsolute(fileName)
  ) {
    throw new ResearchStorageError('invalid-path', `非法研究状态文件名: ${fileName}`);
  }
  return fileName;
}

/**
 * 解析存储布局并确保目标位于项目目录内。
 * @param options 存储选项
 * @returns 存储布局
 */
export function resolveResearchStorageLayout(options: ResearchStorageOptions): ResearchStorageLayout {
  /** 项目目录绝对路径 */
  const projectDir = path.resolve(options.projectDir);
  /** 校验后的文件名 */
  const fileName = assertSafeFileName(options.fileName ?? RESEARCH_STORE_FILE);
  /** 状态文件绝对路径 */
  const filePath = path.resolve(projectDir, fileName);
  if (filePath === projectDir || !isInsideRoot(projectDir, filePath)) {
    throw new ResearchStorageError('invalid-path', `研究状态文件逃逸项目目录: ${filePath}`);
  }
  try {
    // info 已存在的符号链接需要按真实路径二次校验，缺失文件按真实根目录重建目标
    const realRoot = fs.realpathSync(projectDir);
    const realTarget = fs.existsSync(filePath) ? fs.realpathSync(filePath) : path.join(realRoot, fileName);
    if (realTarget === realRoot || !isInsideRoot(realRoot, realTarget)) {
      throw new ResearchStorageError('invalid-path', `研究状态文件逃逸真实项目目录: ${realTarget}`);
    }
  } catch (error) {
    // info 项目目录尚不存在时允许后续写入创建
    if (error instanceof ResearchStorageError) {
      throw error;
    }
  }
  return { projectDir, filePath };
}
