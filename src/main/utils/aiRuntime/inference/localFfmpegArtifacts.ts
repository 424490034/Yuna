// info 本地 FFmpeg 归档处理工具：下载地址、解压与二进制定位
// info 与下载服务分离，便于单测解压/定位逻辑

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

import type { LocalFfmpegArchive } from '../../../../shared/ide/localFfmpegRuntime'

/** 二进制文件名（Windows 补 .exe） */
export function ffmpegBinaryName(base: 'ffmpeg' | 'ffprobe'): string {
  return process.platform === 'win32' ? `${base}.exe` : base
}

/** 递归查找指定文件名（返回最浅层命中） */
export function findFfmpegBinary(rootDir: string, fileName: string): string | null {
  if (!fs.existsSync(rootDir)) return null
  const queue: string[] = [rootDir]
  while (queue.length > 0) {
    const dir = queue.shift() as string
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    const hit = entries.find(
      (entry) => entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase(),
    )
    if (hit) return path.join(dir, hit.name)
    for (const entry of entries) {
      if (entry.isDirectory()) queue.push(path.join(dir, entry.name))
    }
  }
  return null
}

/** 递归统计目录字节数 */
export function directoryBytes(dir: string): number {
  let total = 0
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      total += directoryBytes(full)
    } else {
      try {
        total += fs.statSync(full).size
      } catch {
        // info 统计期间文件被删除时忽略
      }
    }
  }
  return total
}

/** 使用系统 tar 解压（Windows bsdtar / Linux GNU tar / macOS bsdtar） */
export function extractFfmpegArchive(
  archivePath: string,
  destDir: string,
  signal: AbortSignal,
): Promise<void> {
  const tarExe =
    process.platform === 'win32'
      ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : 'tar'
  return new Promise<void>((resolve, reject) => {
    const child = spawn(tarExe, ['-xf', archivePath, '-C', destDir], {
      signal,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`解压失败（退出码 ${code ?? 'unknown'}）：${stderr.slice(-300)}`))
      }
    })
  })
}

/** 判断当前网络环境是否更适合优先走 GitHub 镜像 */
function preferGithubMirror(): boolean {
  if ((process.env.NPM_CONFIG_REGISTRY ?? '').includes('npmmirror')) return true
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Shanghai'
  } catch {
    return false
  }
}

/** 构造归档下载地址列表（自定义镜像优先；国内网络优先公共 GitHub 镜像） */
export function buildLocalFfmpegUrls(archive: LocalFfmpegArchive): string[] {
  const urls: string[] = []
  const mirror = (process.env.YUNA_FFMPEG_MIRROR ?? '').trim()
  if (/^https?:\/\//.test(mirror)) {
    urls.push(`${mirror.replace(/\/$/, '')}/${archive.url}`)
  }
  if (archive.mirror !== 'github') {
    urls.push(archive.url)
    return urls
  }
  const proxies = [`https://gh-proxy.com/${archive.url}`, `https://ghproxy.net/${archive.url}`]
  if (preferGithubMirror()) {
    urls.push(...proxies, archive.url)
  } else {
    urls.push(archive.url, ...proxies)
  }
  return urls
}
