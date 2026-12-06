// info Filee 可选引擎安装器
// info 组件统一经下载中心下载，再按 Filee 目录布局解包并写入标记

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { resolveEngineCatalog, resolveEnginePackage, type FileeEngineComponent } from './engineCatalog'
import { copyVcRuntime, unpackComponent } from './engineUnpack'
import { getFileeEngineDir } from './paths'
import { downloadToFile } from '../aiRuntime/inference/resilientDownload'
import { createDownloadGroup } from '../aiRuntime/downloadCenter/downloadGroup'
import type { FileeEngineInstallProgress } from './types'

/** 正在安装的包（进程内防并发） */
const activePackages = new Map<string, AbortController>()

/** 计算文件 sha256 */
async function sha256File(file: string): Promise<string> {
  const hash = crypto.createHash('sha256')
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(file, { highWaterMark: 8 * 1024 * 1024 })
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve())
    stream.on('error', reject)
  })
  return hash.digest('hex').toUpperCase()
}

/** 读取组件标记 */
function markerMatches(root: string, component: FileeEngineComponent): boolean {
  const marker = component.kind === 'oxt'
    ? path.join(root, 'libreoffice', 'share', 'extensions', component.id === 'h2orestart' ? 'H2Orestart' : component.id, '.filee-component')
    : path.join(root, component.id, '.filee-component')
  try {
    return fs.readFileSync(marker, 'utf8').trim().toUpperCase() === component.sha256.toUpperCase()
  } catch {
    return false
  }
}

/**
 * 安装 Filee 可选引擎
 * @param packageId 引擎标识
 * @param onProgress 进度回调
 * @param signal 取消信号
 */
export async function installFileeEngine(
  packageId: string,
  onProgress: (progress: FileeEngineInstallProgress) => void,
  signal: AbortSignal,
): Promise<void> {
  if (activePackages.has(packageId)) throw new Error('该引擎正在安装')
  const combined = new AbortController()
  activePackages.set(packageId, combined)
  const forwardAbort = (): void => combined.abort()
  signal.addEventListener('abort', forwardAbort, { once: true })
  if (signal.aborted) combined.abort()
  // 本次安装的下载批次
  const group = createDownloadGroup({
    kind: 'filee.engine',
    source: 'ide.filee.engine',
    title: '转换引擎安装',
  })

  try {
    const catalog = resolveEngineCatalog()
    const enginePackage = resolveEnginePackage(packageId)
    const missing = enginePackage.components.filter((id) => !catalog.components.has(id))
    if (missing.length > 0) throw new Error(`当前平台无法下载 ${packageId}`)
    const pending = enginePackage.components
      .map((id) => catalog.components.get(id) as FileeEngineComponent)
      .filter((component) => !markerMatches(getFileeEngineDir(), component))
    const total = Math.max(1, pending.reduce((sum, component) => sum + component.size, 0))
    let done = 0
    const root = getFileeEngineDir()
    fs.mkdirSync(path.join(root, '.downloads'), { recursive: true })

    for (const component of pending) {
      if (combined.signal.aborted) throw new Error('download cancelled')
      const ext = path.extname(new URL(component.url).pathname)
      const file = path.join(root, '.downloads', `${component.id}-${component.version}${ext}`)
      const offset = done
      onProgress({ engineId: packageId, stage: 'downloading', fraction: offset / total, bytesDone: offset, bytesTotal: total })
      await downloadToFile({
        urls: [component.url],
        dest: file,
        signal: combined.signal,
        minBytes: component.size,
        source: 'ide.filee.engine',
        group,
        requireDownloadCenter: true,
        onProgress: (progress) => {
          const bytes = offset + progress.loaded
          onProgress({ engineId: packageId, stage: 'downloading', fraction: Math.min(1, bytes / total), bytesDone: bytes, bytesTotal: total })
        },
      })
      onProgress({ engineId: packageId, stage: 'verifying', fraction: Math.min(1, (offset + component.size) / total), bytesDone: offset + component.size, bytesTotal: total })
      const digest = await sha256File(file)
      if (digest !== component.sha256.toUpperCase()) {
        fs.rmSync(file, { force: true })
        throw new Error(`${component.id} 校验失败，已删除下载文件`)
      }
      onProgress({ engineId: packageId, stage: 'unpacking', fraction: Math.min(1, (offset + component.size) / total), bytesDone: offset + component.size, bytesTotal: total })
      await unpackComponent(component, file, root, catalog.components, combined.signal)
      fs.rmSync(file, { force: true })
      done += component.size
    }
    if (pending.length > 0 && enginePackage.components.includes('vcruntime')) copyVcRuntime(root, catalog.components)
  } finally {
    signal.removeEventListener('abort', forwardAbort)
    activePackages.delete(packageId)
  }
}

/**
 * 取消引擎安装
 * @param packageId 引擎标识
 * @returns 是否找到在途安装
 */
export function cancelFileeEngineInstall(packageId: string): boolean {
  const controller = activePackages.get(packageId)
  if (!controller) return false
  controller.abort()
  return true
}
