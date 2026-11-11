/**
 * 目录自愈工具：确保目标路径是目录。
 *
 * 本地模型缓存历史损坏时，目录位置可能被同名文件占用，后续 mkdir 会抛
 * ENOTDIR（not a directory）。这里逐级向上修复：同名文件先清理，再重建目录。
 */

import fs from 'node:fs'
import path from 'node:path'

/** 读取 errno 风格错误码 */
function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined
}

/** 递归确保单级路径为目录 */
async function ensureDirectoryNode(dir: string): Promise<void> {
  try {
    const stat = await fs.promises.lstat(dir)
    if (stat.isDirectory()) {
      return
    }
    // info 同名文件/符号链接占用目录位置：清理后重建
    await fs.promises.rm(dir, { recursive: true, force: true })
  } catch (error) {
    const code = errorCode(error)
    // info ENOTDIR 表示祖先路径是文件，交给父级递归修复
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      throw error
    }
  }
  const parent = path.dirname(dir)
  if (parent !== dir) {
    await ensureDirectoryNode(parent)
  }
  await fs.promises.mkdir(dir)
}

/**
 * 确保目标路径为目录（同名文件会被清理）。
 * @param target 目标目录路径
 */
export async function ensureDirectoryPath(target: string): Promise<void> {
  await ensureDirectoryNode(path.resolve(target))
}
