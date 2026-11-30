// info 外部模型目录文件工具
// info 递归扫描、目录链接与语音就绪标记读写，不复制用户文件

import fs from 'node:fs'
import path from 'node:path'

/** 语音模型就绪标记文件名 */
const READY_MARKER = '.ready.json'

/** 按模型就绪标记目录 */
const MODEL_READY_DIR = '.ready'

/**
 * 递归查找指定文件名
 * @param root 根目录
 * @param names 目标文件名
 * @returns 文件名到完整路径的映射
 */
export async function findFiles(
  root: string,
  names: readonly string[],
): Promise<Record<string, string>> {
  const found: Record<string, string> = {}
  const wanted = new Set(names)
  const walk = async (dir: string): Promise<void> => {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        await walk(full)
      } else if (entry.isFile() && wanted.has(entry.name) && !found[entry.name]) {
        found[entry.name] = full
      }
      if (Object.keys(found).length === wanted.size) return
    }
  }
  await walk(root)
  return found
}

/**
 * 创建目录链接（已存在真实目录时拒绝覆盖）
 * @param linkPath 链接落点
 * @param target 用户目录
 */
export async function createDirLink(linkPath: string, target: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(linkPath), { recursive: true })
  let existing: fs.Stats | null = null
  try {
    existing = await fs.promises.lstat(linkPath)
  } catch {
    existing = null
  }
  if (existing) {
    if (!existing.isSymbolicLink()) {
      throw new Error('目标缓存位置已被内置下载占用，请先移除内置模型')
    }
    await removeDirLink(linkPath)
  }
  await fs.promises.symlink(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
}

/**
 * 移除目录链接（只删链接，不触碰目标目录）
 * @param linkPath 链接路径
 */
export async function removeDirLink(linkPath: string): Promise<void> {
  try {
    const stat = await fs.promises.lstat(linkPath)
    if (!stat.isSymbolicLink()) return
    try {
      await fs.promises.unlink(linkPath)
    } catch {
      await fs.promises.rmdir(linkPath)
    }
  } catch {
    // info 链接不存在时忽略
  }
}

/**
 * 写入语音模型就绪标记
 * @param markerDir 标记目录
 * @param modelId 模型键
 * @param repo 仓库
 */
export async function writeVoiceMarker(
  markerDir: string,
  modelId: string,
  repo: string,
): Promise<void> {
  await fs.promises.mkdir(markerDir, { recursive: true })
  await fs.promises.mkdir(path.join(markerDir, MODEL_READY_DIR), { recursive: true })
  const marker = { modelId, repo, downloadedAt: new Date().toISOString(), bytes: 0 }
  const text = JSON.stringify(marker)
  await fs.promises.writeFile(path.join(markerDir, READY_MARKER), text, 'utf8')
  await fs.promises.writeFile(path.join(markerDir, MODEL_READY_DIR, `${modelId}.json`), text, 'utf8')
}

/** 读取按模型就绪标记 */
export async function readVoiceModelMarker(
  markerDir: string,
  modelId: string,
): Promise<{ modelId: string; repo?: string } | null> {
  try {
    const raw = await fs.promises.readFile(
      path.join(markerDir, MODEL_READY_DIR, `${modelId}.json`),
      'utf8',
    )
    const parsed = JSON.parse(raw) as { modelId?: unknown; repo?: unknown }
    if (typeof parsed.modelId !== 'string') return null
    return {
      modelId: parsed.modelId,
      ...(typeof parsed.repo === 'string' ? { repo: parsed.repo } : {}),
    }
  } catch {
    return null
  }
}

/** 删除按模型就绪标记 */
export async function removeVoiceModelMarker(
  markerDir: string,
  modelId: string,
): Promise<void> {
  await fs.promises.rm(path.join(markerDir, MODEL_READY_DIR, `${modelId}.json`), { force: true })
}

/**
 * 读取语音模型就绪标记的 modelId
 * @param markerDir 标记目录
 * @returns 标记模型键（不存在返回 null）
 */
export async function readMarkerModelId(markerDir: string): Promise<string | null> {
  try {
    const raw = await fs.promises.readFile(path.join(markerDir, READY_MARKER), 'utf8')
    const parsed = JSON.parse(raw) as { modelId?: unknown }
    return typeof parsed.modelId === 'string' ? parsed.modelId : null
  } catch {
    return null
  }
}

/** 删除语音模型就绪标记 */
export async function removeVoiceMarker(markerDir: string): Promise<void> {
  await fs.promises.rm(path.join(markerDir, READY_MARKER), { force: true })
}

/** 导出标记文件名（清理逻辑复用） */
export const VOICE_READY_MARKER = READY_MARKER
