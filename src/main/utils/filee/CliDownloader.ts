// info Filee CLI 下载器
// info 职责：下载 → SHA256 校验 → 解压 → 完整性检查 → 写版本标记
// info 通过上下文回调与 CliManager 的状态机协作，避免循环依赖

import fs from 'node:fs'
import path from 'node:path'

import { aiLogger } from '../logger'
import {
  fileeAssetName,
  fileeCliPath,
  fileeDownloadUrls,
  getFileeAppDir,
  getFileeDownloadsDir,
  writeFileeVersionMarker,
} from './paths'
import { FILEE_ASSET_MIN_BYTES, FILEE_SHA256SUMS_NAME } from './types'
import type { FileeDownloadProgress } from './types'

// info 下载上下文
export interface FileeDownloadContext {
  /** 代际失效检查（remove 后旧流程退出） */
  isStale: () => boolean
  /** 写入下载进度 */
  setProgress: (progress: FileeDownloadProgress) => void
  /** 失效时的产物清理 */
  onStale: () => void
}

// info 下载主流程：下载 → 校验 → 解压 → 写标记
export async function runFileeDownload(signal: AbortSignal, ctx: FileeDownloadContext): Promise<void> {
  if (ctx.isStale()) return
  const asset = fileeAssetName()
  const urls = fileeDownloadUrls(asset)
  const downloadsDir = getFileeDownloadsDir()
  const archivePath = path.join(downloadsDir, asset)
  fs.mkdirSync(downloadsDir, { recursive: true })

  // info 阶段一：下载（镜像回退）
  let currentUrl = urls[0]
  ctx.setProgress({ loaded: 0, percent: 0, phase: 'download', url: currentUrl })
  const { downloadToFile } = await import('../aiRuntime/inference/resilientDownload')
  const minBytes = FILEE_ASSET_MIN_BYTES[asset] ?? 64 * 1024 * 1024
  const result = await downloadToFile({
    urls,
    dest: archivePath,
    signal,
    minBytes,
    source: 'ide.filee.cli',
    requireDownloadCenter: true,
    onProgress: (p) => {
      ctx.setProgress({
        loaded: p.loaded,
        total: p.total,
        percent: p.percent,
        bytesPerSecond: p.bytesPerSecond,
        etaSeconds: p.etaSeconds,
        url: currentUrl,
        phase: 'download',
      })
    },
    onAttempt: (info) => {
      currentUrl = info.url
      ctx.setProgress({ loaded: 0, percent: 0, phase: 'download', url: info.url, attempt: info.attempt })
    },
  })
  aiLogger.info(`[filee] downloaded ${asset} via ${result.url} (${result.attempts} attempts)`)
  if (ctx.isStale()) return

  // info 阶段 1.5：SHA256 完整性校验（失败即删包抛错）
  await verifyDownloadedArchive(asset, archivePath, signal)
  if (ctx.isStale()) return

  // info 阶段二：解压（win zip / unix tar.gz）
  ctx.setProgress({ loaded: 0, percent: 100, phase: 'extract' })
  fs.mkdirSync(getFileeAppDir(), { recursive: true })
  await extractArchive(archivePath, getFileeAppDir(), signal)
  if (ctx.isStale()) {
    ctx.onStale()
    return
  }

  // info 阶段三：校验 CLI 存在、内置引擎在位、文件数达标，并写版本标记
  if (!fs.existsSync(fileeCliPath())) {
    throw new Error(`filee-cli not found after extract: ${fileeCliPath()}`)
  }
  const sentinel = path.join(getFileeAppDir(), 'engines', '7zip', process.platform === 'win32' ? '7z.exe' : '7z')
  if (!fs.existsSync(sentinel)) {
    throw new Error(`bundled engines missing after extract: ${sentinel}`)
  }
  const fileCount = countFilesRecursive(getFileeAppDir())
  if (fileCount < 300) {
    throw new Error(`extract incomplete: only ${fileCount} files (expected >= 300)`)
  }
  writeFileeVersionMarker()

  // info 清理下载包（解压后即弃，节省磁盘）
  fs.rmSync(archivePath, { force: true })
  aiLogger.info('[filee] cli ready at', fileeCliPath())
}

// info SHA256 完整性校验：清单下载失败仅告警跳过，哈希不匹配则删包抛错
async function verifyDownloadedArchive(asset: string, archivePath: string, signal: AbortSignal): Promise<void> {
  const { downloadToFile } = await import('../aiRuntime/inference/resilientDownload')
  const { parseSha256Sums, verifyFileSha256 } = await import('./vendor/sha256')
  const sumsPath = path.join(getFileeDownloadsDir(), FILEE_SHA256SUMS_NAME)
  try {
    await downloadToFile({
      urls: fileeDownloadUrls(FILEE_SHA256SUMS_NAME),
      dest: sumsPath,
      signal,
      minBytes: 64,
      source: 'ide.filee.metadata',
      requireDownloadCenter: true,
      policy: { maxAttempts: 2, idleTimeoutMs: 20000 },
    })
  } catch (error: unknown) {
    aiLogger.warn('[filee] SHA256SUMS download failed, skip hash verify:', error)
    return
  }
  const expected = parseSha256Sums(fs.readFileSync(sumsPath, 'utf-8'))[asset]
  fs.rmSync(sumsPath, { force: true })
  if (!expected) {
    aiLogger.warn(`[filee] no hash entry for ${asset} in SHA256SUMS, skip hash verify`)
    return
  }
  const matched = await verifyFileSha256(archivePath, expected)
  if (!matched) {
    fs.rmSync(archivePath, { force: true })
    throw new Error(`SHA256 mismatch for ${asset}: expected ${expected}`)
  }
  aiLogger.info(`[filee] sha256 verified: ${asset}`)
}

// info 递归统计目录下文件数（解压完整性校验用）
function countFilesRecursive(dir: string): number {
  let count = 0
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()!
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.isDirectory()) stack.push(path.join(current, entry.name))
      else if (entry.isFile()) count += 1
    }
  }
  return count
}

// info 解压发布包到目标目录（win 用系统 tar.exe 支持 zip；unix 用 tar -xzf）
async function extractArchive(archivePath: string, destDir: string, signal: AbortSignal): Promise<void> {
  const { spawn } = await import('node:child_process')
  const isZip = archivePath.endsWith('.zip')
  const tarExe =
    process.platform === 'win32'
      ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : 'tar'
  const args = isZip ? ['-xf', archivePath, '-C', destDir] : ['-xzf', archivePath, '-C', destDir]
  await new Promise<void>((resolve, reject) => {
    const child = spawn(tarExe, args, { signal, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`tar extract failed (code ${code}): ${stderr.slice(-500)}`))
    })
  })
  // info unix 包内容在 Filee/ 子目录，需上提一层
  if (process.platform !== 'win32') {
    const nested = path.join(destDir, 'Filee')
    if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) {
      for (const entry of fs.readdirSync(nested)) {
        fs.renameSync(path.join(nested, entry), path.join(destDir, entry))
      }
      fs.rmSync(nested, { recursive: true, force: true })
    }
    try {
      fs.chmodSync(fileeCliPath(), 0o755)
    } catch (error) {
      aiLogger.warn('[filee] chmod cli failed:', error)
    }
  }
}
