// info Office→PDF 文件夹监听（原生轮询）
// info 用途：目标为 pdf 且启用 LibreOffice 优先时接管 filee watch，逐文件复用转换分流
// info 输出目录默认 <folder>/converted；开启 moveOriginals 时转换后的原文件移到 <folder>/originals

import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'

import { aiLogger } from '../logger'
import { resolveFileeCliPath } from './CliManager'
import { buildConvertArgs } from './cliArgs'
import { runCliProcess } from './cliProcess'
import { partitionOfficePdfSources } from './officeFormats'
import { resolveSofficePath, runSofficePdfBatch } from './officePdfService'
import type { FileeFileResult } from './types'

// info 轮询间隔与文件稳定判定时长
const SCAN_INTERVAL_MS = 1500
const SETTLE_MS = 2000

// info 稳定性跟踪条目
export interface SettleEntry {
  /** 文件大小 */
  size: number
  /** 修改时间 */
  mtimeMs: number
  /** 首次观测到该状态的时刻 */
  since: number
}

// info 计算本轮可转换（稳定）文件，并更新跟踪表（纯函数便于测试）
export function collectSettleReady(input: {
  now: number
  settleMs: number
  files: Array<{ path: string; size: number; mtimeMs: number }>
  pending: Map<string, SettleEntry>
  processed: ReadonlySet<string>
}): { ready: string[]; pending: Map<string, SettleEntry> } {
  const ready: string[] = []
  const next = new Map<string, SettleEntry>()
  for (const file of input.files) {
    if (input.processed.has(file.path)) continue
    const previous = input.pending.get(file.path)
    if (!previous || previous.size !== file.size || previous.mtimeMs !== file.mtimeMs) {
      // info 新建或仍在变化：重置计时，等待稳定
      next.set(file.path, { size: file.size, mtimeMs: file.mtimeMs, since: input.now })
      continue
    }
    if (input.now - previous.since >= input.settleMs) {
      ready.push(file.path)
      continue
    }
    next.set(file.path, previous)
  }
  return { ready, pending: next }
}

// info 监听句柄
export interface OfficeWatchHandle {
  /** 停止监听 */
  stop: () => void
}

// info 启动 Office→PDF 监听
export function startOfficePdfWatch(input: {
  folder: string
  outputDir?: string
  moveOriginals?: boolean
  onResult: (result: FileeFileResult) => void
  isCancelled: () => boolean
}): OfficeWatchHandle {
  const folder = path.resolve(input.folder)
  const outputDir = input.outputDir ? path.resolve(input.outputDir) : path.join(folder, 'converted')
  const originalsDir = path.join(folder, 'originals')
  const processed = new Set<string>()
  let pending = new Map<string, SettleEntry>()
  let busy = false
  let stopped = false
  let firstScan = true

  // info 生成本目录下不冲突的目标路径（重名追加序号）
  const uniquePath = async (dir: string, fileName: string): Promise<string> => {
    await fs.mkdir(dir, { recursive: true })
    const ext = path.extname(fileName)
    const base = path.basename(fileName, ext)
    let seq = 0
    for (;;) {
      const candidate = seq === 0 ? path.join(dir, fileName) : path.join(dir, `${base} (${seq})${ext}`)
      try {
        await fs.access(candidate)
      } catch {
        return candidate
      }
      seq += 1
    }
  }

  // info 搬运产物到输出目录
  const placeOutput = async (sourcePath: string, fromPath: string): Promise<string> => {
    const target = await uniquePath(outputDir, `${path.basename(sourcePath, path.extname(sourcePath))}.pdf`)
    await fs.rename(fromPath, target).catch(async () => {
      await fs.copyFile(fromPath, target)
      await fs.rm(fromPath, { force: true })
    })
    return target
  }

  // info 移动原文件到 originals（可选）
  const moveOriginal = async (sourcePath: string): Promise<void> => {
    if (!input.moveOriginals) return
    const target = await uniquePath(originalsDir, path.basename(sourcePath))
    await fs.rename(sourcePath, target).catch(async () => {
      await fs.copyFile(sourcePath, target)
      await fs.rm(sourcePath, { force: true })
    })
  }

  // info 用 filee-cli 转换非 Office 文件（一次性批量）
  const convertViaCli = async (sources: string[]): Promise<void> => {
    if (sources.length === 0) return
    const cliPath = resolveFileeCliPath()
    if (!cliPath) {
      for (const source of sources) input.onResult({ source, error: 'filee-cli not installed' })
      return
    }
    const args = buildConvertArgs({ sources, target: 'pdf', outputDir })
    const { code, stdout, stderr } = await runCliProcess(cliPath, args, {
      timeoutMs: 30 * 60 * 1000,
    })
    const lines = [...stdout.split(/\r?\n/), ...stderr.split(/\r?\n/)].map((l) => l.trim())
    for (const source of sources) {
      const base = path.basename(source)
      const okLine = lines.find((l) => l.startsWith('ok') && l.includes(base))
      const failLine = lines.find((l) => l.startsWith('fail') && l.includes(base))
      if (okLine) {
        const arrow = okLine.indexOf('->')
        const output = arrow >= 0 ? okLine.slice(arrow + 2).replace(/\s+\(missing fonts:[^()]*\)\s*$/i, '').trim() : undefined
        input.onResult({ source, ...(output ? { output } : {}) })
        processed.add(source)
        await moveOriginal(source)
      } else {
        input.onResult({ source, error: failLine ? failLine.slice(failLine.indexOf(':') + 1).trim() : `filee-cli exit ${code}` })
      }
    }
  }

  // info 一轮转换：Office 走 soffice，其余走 filee-cli，soffice 失败回退 CLI
  const convertBatch = async (files: string[]): Promise<void> => {
    const { officeIndices, otherIndices } = partitionOfficePdfSources({ sources: files, target: 'pdf', enabled: true })
    const other = otherIndices.map((i) => files[i])
    if (officeIndices.length > 0) {
      const soffice = resolveSofficePath()
      const officeSources = officeIndices.map((i) => files[i])
      if (!soffice) {
        other.push(...officeSources)
      } else {
        const tempOut = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-watch-soffice-'))
        const batch = await runSofficePdfBatch({ exePath: soffice, sources: officeSources, outDir: tempOut })
        for (let offset = 0; offset < officeSources.length; offset += 1) {
          const source = officeSources[offset]
          const item = batch.items[offset]
          if (item.output) {
            const output = await placeOutput(source, item.output)
            input.onResult({ source, output })
            processed.add(source)
            await moveOriginal(source)
          } else {
            // info soffice 失败：回退 filee-cli
            other.push(source)
          }
        }
        await fs.rm(tempOut, { recursive: true, force: true }).catch(() => undefined)
      }
    }
    await convertViaCli(other)
  }

  // info 扫描文件夹（目录下普通文件，跳过隐藏与输出/原件目录）
  const scan = async (): Promise<void> => {
    if (stopped || input.isCancelled() || busy) return
    let entries: import('node:fs').Dirent[] = []
    try {
      entries = await fs.readdir(folder, { withFileTypes: true })
    } catch {
      return
    }
    const files: Array<{ path: string; size: number; mtimeMs: number }> = []
    for (const entry of entries) {
      if (!entry.isFile()) continue
      if (entry.name.startsWith('.')) continue
      const full = path.join(folder, entry.name)
      const resolved = path.resolve(full)
      if (resolved === outputDir || resolved === originalsDir) continue
      try {
        const stat = await fs.stat(resolved)
        files.push({ path: resolved, size: stat.size, mtimeMs: stat.mtimeMs })
      } catch {
        // info 读取失败忽略该文件
      }
    }
    // info 首轮：未开启 move-originals 时忽略既有文件，避免批量误转
    if (firstScan && !input.moveOriginals) {
      for (const file of files) processed.add(file.path)
      firstScan = false
    } else {
      firstScan = false
    }
    const { ready, pending: nextPending } = collectSettleReady({
      now: Date.now(),
      settleMs: SETTLE_MS,
      files,
      pending,
      processed,
    })
    pending = nextPending
    if (ready.length === 0) return
    busy = true
    try {
      await convertBatch(ready)
    } catch (error: unknown) {
      aiLogger.warn('[filee] office watch convert failed:', error)
    } finally {
      busy = false
    }
  }

  const timer = setInterval(() => {
    void scan()
  }, SCAN_INTERVAL_MS)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  void scan()

  return {
    stop: () => {
      stopped = true
      clearInterval(timer)
    },
  }
}
