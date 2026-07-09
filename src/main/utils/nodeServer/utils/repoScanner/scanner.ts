/**
 * 递归扫描Agent定义文件
 * 支持.md/.yaml/.yml格式，深度限制、文件数上限、目录跳过
 */
import fs from 'fs';
import path from 'path';
import type { ScannedAgentFile } from './types';

/* 自动跳过的目录名 */
const SKIP_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'coverage',
  '.cache',
  '.vscode',
  '.idea',
  '__pycache__',
  '.DS_Store',
  'vendor',
]);

/* 最大扫描文件数 */
const MAX_FILE_COUNT = 100;

/* 支持的文件扩展名 */
const SUPPORTED_EXTENSIONS = new Set(['.md', '.yaml', '.yml']);

/**
 * 递归扫描指定目录下的Agent定义文件
 * @param rootDir 根目录绝对路径
 * @param recursive 是否递归
 * @param maxDepth 最大深度
 * @returns 扫描到的文件列表
 */
export async function scanMarkdownFiles(
  rootDir: string,
  recursive: boolean = true,
  maxDepth: number = 3,
): Promise<ScannedAgentFile[]> {
  const results: ScannedAgentFile[] = [];
  /* 递归扫描内部函数 */
  await scanDir(rootDir, rootDir, recursive, maxDepth, 0, results);
  return results;
}

/**
 * 递归扫描目录
 */
async function scanDir(
  currentDir: string,
  rootDir: string,
  recursive: boolean,
  maxDepth: number,
  currentDepth: number,
  results: ScannedAgentFile[],
): Promise<void> {
  /* 超过最大深度则停止 */
  if (currentDepth > maxDepth) {
    return;
  }
  /* 超过文件数上限则停止 */
  if (results.length >= MAX_FILE_COUNT) {
    return;
  }

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
  } catch {
    /* 无权限或无法读取则跳过 */
    return;
  }

  for (const entry of entries) {
    /* 超过文件数上限则停止 */
    if (results.length >= MAX_FILE_COUNT) {
      return;
    }

    const fullPath = path.join(currentDir, entry.name);
    const relativePath = path.relative(rootDir, fullPath);

    /* 显式跳过符号链接（防止跟随到预期范围外的文件/目录） */
    if (entry.isSymbolicLink()) {
      continue;
    }

    if (entry.isDirectory()) {
      /* 跳过无关目录 */
      if (SKIP_DIR_NAMES.has(entry.name)) {
        continue;
      }
      /* 递归扫描子目录 */
      if (recursive) {
        await scanDir(
          fullPath,
          rootDir,
          recursive,
          maxDepth,
          currentDepth + 1,
          results,
        );
      }
    } else if (entry.isFile()) {
      /* 检查文件扩展名是否在支持列表中 */
      const ext = path.extname(entry.name).toLowerCase();
      if (!SUPPORTED_EXTENSIONS.has(ext)) {
        continue;
      }
      /* 获取文件大小 */
      let fileSize = 0;
      try {
        const stat = await fs.promises.stat(fullPath);
        fileSize = stat.size;
      } catch {
        /* 无法获取大小则跳过 */
        continue;
      }
      /* 计算父目录名（用于分类推断） */
      const parentDir = currentDepth > 0 ? path.basename(currentDir) : null;
      results.push({
        filePath: fullPath,
        relativePath,
        fileName: path.basename(entry.name, ext),
        fileSize,
        parentDir,
      });
    }
  }
}
