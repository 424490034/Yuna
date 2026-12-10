// info Office 文档 → PDF 的 LibreOffice 直转服务
// info 职责：定位 soffice、构建转换参数、批量执行（进程级串行）、按源映射产物

import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

import { aiLogger } from '../logger'
import { getFileeAppDir, getFileeEngineDir } from './paths'
import { findProgramFolder } from './engineUnpack'

// info 单批 soffice 转换超时（毫秒）
const SOFFICE_TIMEOUT_MS = 10 * 60 * 1000

// info 本进程专用的 LibreOffice 临时用户目录（并发隔离，串行复用）
const SOFFICE_PROFILE_DIR = path.join(os.tmpdir(), `yuna-soffice-profile-${process.pid}`)

// info 各平台 soffice 可执行文件名
export function sofficeExecutableName(): string {
  return process.platform === 'win32' ? 'soffice.exe' : 'soffice'
}

// info 在程序目录中拼出 soffice 可执行路径（目录为空返回空数组）
function folderToExe(folder: string | null, exe: string): string[] {
  return folder ? [path.join(folder, exe)] : []
}

// info 收集 soffice 候选路径（环境变量 → Filee 引擎目录 → 内置目录 → 系统安装）
export function collectSofficeCandidates(): string[] {
  const exe = sofficeExecutableName()
  const candidates: string[] = []
  // info 环境变量优先（可指向目录或可执行文件）
  const override = process.env.YUNA_LIBREOFFICE_PATH?.trim()
  if (override) {
    const stat = safeStat(override)
    candidates.push(stat?.isDirectory() ? path.join(override, exe) : override)
  }
  // info IDE 管理的 Filee 引擎目录
  candidates.push(...folderToExe(findProgramFolder('libreoffice', path.join(getFileeEngineDir(), 'libreoffice')), exe))
  // info 打包内置的 Filee 运行时引擎目录
  candidates.push(...folderToExe(findProgramFolder('libreoffice', path.join(getFileeAppDir(), 'engines', 'libreoffice')), exe))
  // info 系统安装的 LibreOffice 兜底
  if (process.platform === 'win32') {
    const programFiles = process.env['ProgramFiles'] ?? 'C:\\Program Files'
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
    candidates.push(path.join(programFiles, 'LibreOffice', 'program', exe))
    candidates.push(path.join(programFilesX86, 'LibreOffice', 'program', exe))
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/LibreOffice.app/Contents/MacOS/soffice')
  } else {
    candidates.push('/usr/bin/soffice', '/usr/local/bin/soffice', '/opt/libreoffice/program/soffice')
  }
  return [...new Set(candidates)]
}

// info 安全探测路径类型（不存在/异常返回 null）
function safeStat(target: string): fs.Stats | null {
  try {
    return fs.statSync(target)
  } catch {
    return null
  }
}

// info 解析可用的 soffice 路径（找不到返回 null）
export function resolveSofficePath(): string | null {
  for (const candidate of collectSofficeCandidates()) {
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  return null
}

// info 构建 soffice 转换参数（一次性多文件，独立用户目录隔离）
export function buildSofficeConvertArgs(input: {
  outDir: string
  sources: string[]
  profileDir?: string
}): string[] {
  const profile = input.profileDir ?? SOFFICE_PROFILE_DIR
  return [
    `-env:UserInstallation=${pathToFileURL(profile).href}`,
    '--headless',
    '--norestore',
    '--invisible',
    '--nofirststartwizard',
    '--convert-to',
    'pdf',
    '--outdir',
    input.outDir,
    ...input.sources,
  ]
}

// info 推导某个源文件在输出目录下的期望 PDF 名（去扩展名 + .pdf）
export function expectedPdfOutputPath(outDir: string, sourcePath: string): string {
  const base = path.basename(sourcePath, path.extname(sourcePath))
  return path.join(outDir, `${base}.pdf`)
}

// info 单文件转换结果
export interface OfficePdfItemResult {
  source: string
  output?: string
  error?: string
}

// info 批量转换结果
export interface OfficePdfBatchResult {
  items: OfficePdfItemResult[]
  code: number | null
  stdout: string
  stderr: string
}

// info soffice 进程串行链（LibreOffice 单实例，避免并发冲突）
let sofficeTail: Promise<unknown> = Promise.resolve()

// info 串行执行 soffice 任务（前序失败不影响后续）
function withSofficeLock<T>(task: () => Promise<T>): Promise<T> {
  const result = sofficeTail.then(task, task)
  sofficeTail = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

// info 批量把 Office 源转换为 PDF（先复制到暂存目录，规避同名与占用冲突）
export async function runSofficePdfBatch(input: {
  exePath: string
  sources: string[]
  outDir: string
  timeoutMs?: number
  onSpawn?: (child: import('node:child_process').ChildProcess) => void
}): Promise<OfficePdfBatchResult> {
  return withSofficeLock(() => runSofficeInner(input))
}

// info 串行区内的实际批量执行
async function runSofficeInner(input: {
  exePath: string
  sources: string[]
  outDir: string
  timeoutMs?: number
  onSpawn?: (child: import('node:child_process').ChildProcess) => void
}): Promise<OfficePdfBatchResult> {
  const items: OfficePdfItemResult[] = input.sources.map((source) => ({ source }))
  const stageDir = path.join(input.outDir, '.soffice-stage')
  fs.mkdirSync(input.outDir, { recursive: true })
  fs.mkdirSync(stageDir, { recursive: true })
  // info 暂存副本（前缀序号保证同名不冲突）
  const staged: string[] = []
  for (let index = 0; index < input.sources.length; index += 1) {
    const source = input.sources[index]
    const stagedPath = path.join(stageDir, `${index}_${path.basename(source)}`)
    try {
      fs.copyFileSync(source, stagedPath)
      staged.push(stagedPath)
    } catch (error: unknown) {
      items[index] = { source, error: error instanceof Error ? error.message : String(error) }
      staged.push('')
    }
  }
  const runnable = staged.filter((p) => Boolean(p))
  if (runnable.length === 0) {
    fs.rmSync(stageDir, { recursive: true, force: true })
    return { items, code: null, stdout: '', stderr: '' }
  }
  const args = buildSofficeConvertArgs({ outDir: input.outDir, sources: runnable })
  const outcome = await spawnSoffice(input.exePath, args, input.timeoutMs ?? SOFFICE_TIMEOUT_MS, input.onSpawn)
  // info 按暂存序号回填产物（存在即成功，否则按退出码报错）
  for (let index = 0; index < input.sources.length; index += 1) {
    if (items[index].error) continue
    const expected = expectedPdfOutputPath(input.outDir, staged[index])
    if (fs.existsSync(expected)) {
      items[index] = { source: input.sources[index], output: expected }
    } else {
      items[index] = {
        source: input.sources[index],
        error: `soffice 转换失败（exit ${outcome.code ?? 'unknown'}）`,
      }
    }
  }
  fs.rmSync(stageDir, { recursive: true, force: true })
  return { items, code: outcome.code, stdout: outcome.stdout, stderr: outcome.stderr }
}

// info 启动 soffice 并收集输出（带超时兜底）
function spawnSoffice(
  exePath: string,
  args: string[],
  timeoutMs: number,
  onSpawn?: (child: import('node:child_process').ChildProcess) => void,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    const child = spawn(exePath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    onSpawn?.(child)
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        // info 超时杀进程失败不阻断收尾
      }
    }, timeoutMs)
    ;(timer as unknown as { unref?: () => void }).unref?.()
    const finish = (code: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('close', (code) => finish(code))
    child.on('error', (error) => {
      stderr += error.message
      aiLogger.warn('[filee] soffice spawn error:', error)
      finish(null)
    })
  })
}
