// info GPT-SoVITS 引擎分片下载与解压
// info 支持断点续传、sha256 校验与多种下载源

import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

import type { GptSovitsDownloadState } from '../../../../../shared/ide/gptsovits'

/** 安装清单文件名 */
const MANIFEST_NAME = 'engine.manifest.json'

/** 清单分片 */
export interface EnginePart {
  /** 文件名 */
  name: string
  /** 字节数 */
  bytes: number
  /** sha256 */
  sha256?: string
}

/** 安装清单 */
export interface EngineManifest {
  /** 版本 */
  version?: string
  /** 总分片字节 */
  total_bytes?: number
  /** 分片列表 */
  parts: EnginePart[]
}

/** 更新阶段 */
export function setEnginePhase(
  state: GptSovitsDownloadState,
  phase: GptSovitsDownloadState['phase'],
  message: string,
): void {
  state.phase = phase
  state.message = message
}

/** 取消检查 */
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('download cancelled')
  }
}

/** 读取 JSON 清单 */
async function fetchJson(url: string, signal?: AbortSignal): Promise<EngineManifest> {
  const res = await fetch(url, {
    headers: { 'cache-control': 'no-cache' },
    ...(signal ? { signal } : {}),
  })
  if (!res.ok) throw new Error(`manifest ${res.status}`)
  return (await res.json()) as EngineManifest
}

/** 获取第一个可用清单 */
export async function fetchEngineManifest(
  bases: string[],
  signal?: AbortSignal,
): Promise<{ manifest: EngineManifest; base: string }> {
  for (const candidate of bases) {
    throwIfAborted(signal)
    try {
      const manifest = await fetchJson(new URL(MANIFEST_NAME, candidate).toString(), signal)
      return { manifest, base: candidate.endsWith('/') ? candidate : `${candidate}/` }
    } catch (error) {
      if (signal?.aborted) throw error
      // info 尝试下一个下载源
    }
  }
  throw new Error('拿不到安装清单（所有下载源都失败）')
}

/** 计算文件 sha256 */
async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256')
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(file, { highWaterMark: 8 * 1024 * 1024 })
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve())
    stream.on('error', reject)
  })
  return hash.digest('hex')
}

/** 执行命令并收集 stderr */
function runCapture(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.once('error', reject)
    child.once('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${path.basename(command)} exit ${code}: ${stderr.slice(-400)}`))
    })
  })
}

/** 解压 zip（Windows/Linux 使用 tar，失败时回退 unzip） */
async function extractZip(zipPath: string, destDir: string): Promise<void> {
  await fsp.mkdir(destDir, { recursive: true })
  try {
    await runCapture('tar', ['-xf', zipPath, '-C', destDir])
  } catch (error) {
    if (process.platform === 'win32') throw error
    await runCapture('unzip', ['-q', '-o', zipPath, '-d', destDir])
  }
}

/** 下载单个分片（支持断点续传） */
async function downloadPart(
  url: string,
  file: string,
  part: EnginePart,
  baseOffset: number,
  state: GptSovitsDownloadState,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal)
  let have = 0
  try {
    have = (await fsp.stat(file)).size
  } catch {
    have = 0
  }
  if (have > part.bytes) {
    await fsp.rm(file, { force: true })
    have = 0
  }
  const res = await fetch(url, {
    headers: have > 0 ? { range: `bytes=${have}-` } : {},
    ...(signal ? { signal } : {}),
  })
  if (!res.ok || (have > 0 && res.status !== 206)) {
    if (res.status === 416) {
      await fsp.rm(file, { force: true })
      return downloadPart(url, file, part, baseOffset, state, signal)
    }
    throw new Error(`HTTP ${res.status}`)
  }
  const fd = fs.openSync(file, have > 0 ? 'r+' : 'w')
  let written = have
  let lastTick = Date.now()
  let lastBytes = written
  try {
    fs.ftruncateSync(fd, have)
    if (res.body) {
      for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
        fs.writeSync(fd, chunk, 0, chunk.length, written)
        written += chunk.length
        state.bytesDone = baseOffset + written
        const now = Date.now()
        if (now - lastTick > 400) {
          state.speed = Math.round(((written - lastBytes) / (now - lastTick)) * 1000)
          lastTick = now
          lastBytes = written
        }
      }
    }
  } finally {
    fs.closeSync(fd)
  }
  if (written !== part.bytes) throw new Error(`size mismatch ${written}/${part.bytes}`)
}

/** 安装前检查磁盘可用空间（至少 1.1 倍分片总量） */
async function assertEnoughDiskSpace(dir: string, needBytes: number): Promise<void> {
  if (needBytes <= 0) return
  try {
    const stats = await fsp.statfs(dir)
    const freeBytes = Number(stats.bavail) * Number(stats.bsize)
    if (freeBytes > 0 && freeBytes < needBytes * 1.1) {
      throw new Error(
        `磁盘空间不足（需要约 ${(needBytes * 1.1 / 1073741824).toFixed(1)} GB，` +
          `可用 ${(freeBytes / 1073741824).toFixed(1)} GB）：${dir}`,
      )
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('磁盘空间不足')) throw error
    // info statfs 不可用时放行，由下载阶段兜底
  }
}

/**
 * 下载并解压全部引擎分片
 * @param params 清单、下载根、目标目录与状态
 */
export async function downloadAndExtractEngine(params: {
  manifest: EngineManifest
  base: string
  dir: string
  state: GptSovitsDownloadState
  signal?: AbortSignal
}): Promise<void> {
  const { manifest, base, dir, state, signal } = params
  throwIfAborted(signal)
  const archiveDir = path.join(dir, '.download', 'parts')
  await fsp.mkdir(archiveDir, { recursive: true })
  state.parts = manifest.parts.length
  state.bytesTotal = manifest.total_bytes ?? manifest.parts.reduce((sum, part) => sum + part.bytes, 0)
  await assertEnoughDiskSpace(dir, state.bytesTotal)
  for (let index = 0; index < manifest.parts.length; index += 1) {
    throwIfAborted(signal)
    const part = manifest.parts[index]
    state.index = index + 1
    const file = path.join(archiveDir, part.name)
    setEnginePhase(state, 'downloading', `下载 ${index + 1}/${manifest.parts.length}：${part.name}`)
    await downloadPart(new URL(part.name, base).toString(), file, part, state.bytesDone, state, signal)
    setEnginePhase(state, 'verifying', `校验 ${part.name}`)
    if (part.sha256 && (await sha256File(file)) !== part.sha256) {
      await fsp.rm(file, { force: true })
      throw new Error(`${part.name} 校验失败（sha256 不一致），已删除，请重试`)
    }
    setEnginePhase(state, 'extracting', `解压 ${index + 1}/${manifest.parts.length}：${part.name}`)
    await extractZip(file, dir)
    await fsp.rm(file, { force: true })
  }
}

/** 写入完成标记 */
export async function writeEngineMarker(dir: string, manifest: EngineManifest): Promise<void> {
  await fsp.writeFile(
    path.join(dir, '.complete.json'),
    JSON.stringify(
      { version: manifest.version, installedAt: new Date().toISOString(), parts: manifest.parts.length },
      null,
      2,
    ),
    'utf8',
  )
}
