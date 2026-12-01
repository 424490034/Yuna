// info Filee 引擎归档解包
// info 统一复用随包的 7-Zip，避免为 zip/tar/conda 引入额外运行时依赖

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { getFileeAppDir } from './paths'

/** 归档解包超时（毫秒） */
const EXTRACT_TIMEOUT_MS = 15 * 60_000

/** 平台目录 */
function platformDir(): string {
  if (process.platform === 'win32') return 'win32'
  if (process.platform === 'darwin') return 'darwin'
  return 'linux'
}

/**
 * 解析随包 7-Zip 可执行文件
 * @returns 可执行文件路径
 */
export function resolveFilee7zPath(): string {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  const name = process.platform === 'win32' ? '7z.exe' : '7zz'
  const relative = path.join('filee', platformDir(), arch, 'engines', '7zip', name)
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath ?? process.cwd()
  const packaged = path.join(resourcesPath, relative)
  if (fs.existsSync(packaged)) return packaged
  // info 未内置 Filee 时（安装包不再附带转换内核），回退到运行时下载的 Portable 包目录；
  // info 该目录与内置布局同构（<app>/engines/7zip/<name>），引擎安装依赖其中的 7-Zip
  const downloaded = path.join(getFileeAppDir(), 'engines', '7zip', name)
  if (fs.existsSync(downloaded)) return downloaded
  const dev = path.join(process.cwd(), 'resources', relative)
  if (!fs.existsSync(dev)) throw new Error('转换内核缺少内置 7-Zip')
  return dev
}

/**
 * 运行 7-Zip 并等待完成
 * @param args 参数
 * @returns 完成 Promise
 */
function run7z(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(resolveFilee7zPath(), args, { windowsHide: true })
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('转换引擎解包超时'))
    }, EXTRACT_TIMEOUT_MS)
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`7-Zip 解包失败（退出码 ${code ?? -1}）：${stderr.slice(-400)}`))
    })
  })
}

/**
 * 解压普通归档到目标目录
 * @param archive 归档路径
 * @param dest 目标目录
 */
export async function extractArchive(archive: string, dest: string): Promise<void> {
  await fs.promises.mkdir(dest, { recursive: true })
  await run7z(['x', '-y', `-o${dest}`, archive])
  if (/[.](tar[.](gz|xz|zst)|tgz|txz)$/i.test(archive)) {
    const nested = findFileWithExt(dest, '.tar')
    if (nested) await run7z(['x', '-y', `-o${dest}`, nested])
  }
}

/** 查找指定扩展名文件 */
function findFileWithExt(dir: string, ext: string): string | null {
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop() as string
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.name.endsWith(ext)) return full
    }
  }
  return null
}

/** 查找 conda 包内的 tar.zst */
function findCondaPayload(dir: string): string | null {
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop() as string
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.name.startsWith('pkg-') && entry.name.endsWith('.tar.zst')) return full
    }
  }
  return null
}

/**
 * 解包 conda 包，仅保留 Windows 需要的 Library/bin 内容
 * @param archive conda 包路径
 * @param dest 目标目录
 */
export async function extractConda(archive: string, dest: string): Promise<void> {
  const tmpRoot = `${archive}.unpack`
  try {
    await fs.promises.rm(tmpRoot, { recursive: true, force: true })
    await extractArchive(archive, tmpRoot)
    const payload = findCondaPayload(tmpRoot)
    if (!payload) throw new Error('conda 包缺少 pkg-*.tar.zst')
    const payloadDir = `${payload}.unpack`
    await extractArchive(payload, payloadDir)
    const binDir = path.join(payloadDir, 'Library', 'bin')
    if (!fs.existsSync(binDir)) throw new Error('conda 包缺少 Library/bin')
    await fs.promises.mkdir(dest, { recursive: true })
    await fs.promises.cp(binDir, dest, { recursive: true, force: true })
    await fs.promises.rm(payloadDir, { recursive: true, force: true })
  } finally {
    await fs.promises.rm(tmpRoot, { recursive: true, force: true })
  }
}

/**
 * 解包 NSIS 安装包（7-Zip 直接抽取安装内容）
 * @param archive 安装包路径
 * @param dest 目标目录
 */
export async function extractNsis(archive: string, dest: string): Promise<void> {
  await extractArchive(archive, dest)
}
