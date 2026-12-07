// info Filee 转换任务管理器
// info 职责：taskId 状态机（queued/running/done/error/cancelled）+ p-queue 并发控制 + spawn filee-cli
// info stdout/stderr 原样透传到任务的 log 字段，解析策略集中在 cliArgs.ts（适配层隔离）

import path from 'node:path'
import fs from 'node:fs/promises'
import { spawn, type ChildProcess } from 'node:child_process'
import PQueue from 'p-queue'

import { aiLogger } from '../logger'
import { resolveFileeCliPath } from './CliManager'
import { buildConvertArgs } from './cliArgs'
import { buildFileeCliEnv } from './cliEnv'
import { runCliProcess } from './cliProcess'
import { countCompletedSources } from './cliProgress'
import { resolveFormatCleanStage } from './formatCleanCore'
import {
  createCleanTempDir,
  postCleanOutput,
  preCleanSource,
  removeCleanTempDir,
  resolveFormatCleanModelConfig,
} from './formatCleanService'
import type { FileeTask, FileeTaskStatus, FileeFileResult } from './types'
import { emitFileeTaskChange } from './taskEvents'

// info 任务并发上限（filee-cli 内部已有 per-engine 并发限制，此处控制进程级并发）
const MAX_CONCURRENT_TASKS = 2

// info 任务记录表（内存态；终态任务超过容量时按创建时间淘汰）
const tasks = new Map<string, FileeTask>()

// info 终态任务保留上限（防止长期驻留内存膨胀）
const MAX_FINISHED_TASKS = 100

// info 任务自增序号
let taskSeq = 0

// info 转换任务队列
const convertQueue = new PQueue({ concurrency: MAX_CONCURRENT_TASKS })

// info watch 常驻进程表（不走队列，独立管理生命周期）
const watchProcesses = new Map<string, ChildProcess>()

// info 运行中转换进程表（running 取消与退出收割用）
const runningProcesses = new Map<string, ChildProcess>()

// info 清洗阶段控制器表（模型调用可取消）
const cleaningControllers = new Map<string, AbortController>()

// info 生成任务 ID（时间戳 + 序号，单调递增且可读）
function nextTaskId(): string {
  taskSeq += 1
  return `ft_${Date.now()}_${taskSeq}`
}

// info 淘汰最老的终态任务，保持内存占用有界
function pruneFinishedTasks(): void {
  const finished = [...tasks.entries()]
    .filter(([, t]) => t.status === 'done' || t.status === 'error' || t.status === 'cancelled')
    .sort((a, b) => a[1].createdAt - b[1].createdAt)
  while (finished.length > MAX_FINISHED_TASKS) {
    const oldest = finished.shift()
    if (oldest) tasks.delete(oldest[0])
  }
}

// info 查询任务
export function getFileeTask(taskId: string): FileeTask | null {
  return tasks.get(taskId) ?? null
}

// info 读取任务是否已取消（隔离 TS 对对象字面量类型的窄化误报，取消发生在其他调用栈）
function isTaskCancelled(task: FileeTask): boolean {
  return tasks.get(task.taskId)?.status === 'cancelled'
}

// info 列出任务（按创建时间倒序，limit 缺省 20）
export function listFileeTasks(limit = 20): FileeTask[] {
  return [...tasks.values()]
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit)
}

// info 取消任务：queued 直接标记取消；running 杀进程；watch 断开常驻进程
export function cancelFileeTask(taskId: string): boolean {
  const task = tasks.get(taskId)
  if (!task) return false
  if (task.kind === 'watch') {
    const child = watchProcesses.get(taskId)
    if (child) {
      child.kill()
      watchProcesses.delete(taskId)
    }
    task.status = 'cancelled'
    task.finishedAt = Date.now()
    emitFileeTaskChange(task)
    return true
  }
  if (task.status === 'queued') {
    task.status = 'cancelled'
    task.finishedAt = Date.now()
    emitFileeTaskChange(task)
    return true
  }
  // info 清洗阶段无 CLI 句柄：中止模型调用
  const cleaning = cleaningControllers.get(taskId)
  if (cleaning) {
    task.status = 'cancelled'
    task.finishedAt = Date.now()
    cleaning.abort()
    cleaningControllers.delete(taskId)
    emitFileeTaskChange(task)
    return true
  }
  // info running 态：杀掉运行中的 CLI 进程，close 回调里不再覆盖终态
  const child = runningProcesses.get(taskId)
  if (child) {
    task.status = 'cancelled'
    task.finishedAt = Date.now()
    child.kill()
    runningProcesses.delete(taskId)
    emitFileeTaskChange(task)
    return true
  }
  return false
}

// info 应用退出前收割全部 filee 子进程（watch 常驻 + 运行中转换），防孤儿进程
export function killAllFileeProcesses(): void {
  for (const [taskId, child] of watchProcesses) {
    try {
      child.kill()
    } catch (error) {
      aiLogger.warn(`[filee] kill watch ${taskId} failed:`, error)
    }
  }
  watchProcesses.clear()
  for (const [taskId, child] of runningProcesses) {
    try {
      child.kill()
    } catch (error) {
      aiLogger.warn(`[filee] kill running ${taskId} failed:`, error)
    }
  }
  runningProcesses.clear()
  // info 中止清洗阶段模型调用
  for (const controller of cleaningControllers.values()) {
    try {
      controller.abort()
    } catch {
      // info 取消失败不影响退出收割
    }
  }
  cleaningControllers.clear()
}

// info 提交转换任务（非阻塞；入队后立即返回任务记录）
export function submitFileeConvert(input: {
  sources: string[]
  target: string
  outputDir?: string
  quality?: number
  extraArgs?: string[]
}): FileeTask {
  const task: FileeTask = {
    taskId: nextTaskId(),
    kind: 'convert',
    status: 'queued',
    sources: [...input.sources],
    target: input.target,
    outputDir: input.outputDir,
    results: [],
    createdAt: Date.now(),
  }
  tasks.set(task.taskId, task)
  pruneFinishedTasks()
  emitFileeTaskChange(task)
  void convertQueue
    .add(() => runConvertTask(task, input))
    .catch((error: unknown) => {
      // info runConvertTask 内部已兜底，此处防御队列层异常
      task.status = 'error'
      task.error = error instanceof Error ? error.message : String(error)
      task.finishedAt = Date.now()
      aiLogger.error('[filee] convert task crashed:', task.taskId, error)
      emitFileeTaskChange(task)
    })
  return task
}

// info 移动转换产物（跨目录/跨盘兜底为复制后删除）
async function moveConvertedFile(sourcePath: string, targetPath: string): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  await fs.rm(targetPath, { force: true })
  try {
    await fs.rename(sourcePath, targetPath)
  } catch {
    await fs.copyFile(sourcePath, targetPath)
    await fs.rm(sourcePath, { force: true })
  }
}

// info 无输出目录时，按原文件名与 CLI 实际产物扩展名推导最终路径
function resolveDefaultOutputPath(sourcePath: string, outputPath: string): string {
  const outExt = path.extname(outputPath)
  const dir = path.dirname(sourcePath)
  const base = path.basename(sourcePath, path.extname(sourcePath))
  const finalPath = path.join(dir, `${base}${outExt}`)
  // info 目标与源同名同扩展时改写后缀，绝不覆盖源文件
  if (path.resolve(finalPath).toLowerCase() === path.resolve(sourcePath).toLowerCase()) {
    return path.join(dir, `${base}.cleaned${outExt}`)
  }
  return finalPath
}

// info 执行单个转换任务（队列回调）
async function runConvertTask(task: FileeTask, input: { quality?: number; extraArgs?: string[] }): Promise<void> {
  if (task.status === 'cancelled') return
  const cliPath = resolveFileeCliPath()
  if (!cliPath) {
    task.status = 'error'
    task.error = 'filee-cli not installed'
    task.finishedAt = Date.now()
    emitFileeTaskChange(task)
    return
  }
  task.status = 'running'
  emitFileeTaskChange(task)
  let cleanModelConfig: Awaited<ReturnType<typeof resolveFormatCleanModelConfig>> = null
  try {
    cleanModelConfig = await resolveFormatCleanModelConfig(task.taskId)
  } catch (error: unknown) {
    aiLogger.warn('[filee] resolve format-clean model failed:', error)
    cleanModelConfig = null
  }
  const decisions = task.sources.map((source) => resolveFormatCleanStage({ sourcePath: source, target: task.target }))
  const needsClean = Boolean(cleanModelConfig) && decisions.some((decision) => decision.stage !== 'none')
  let tempDir: string | null = null
  if (needsClean) {
    try {
      tempDir = await createCleanTempDir(task.taskId)
    } catch (error: unknown) {
      aiLogger.warn('[filee] create clean temp dir failed:', error)
      tempDir = null
    }
  }
  const cleanController = tempDir ? new AbortController() : null
  if (cleanController) {
    cleaningControllers.set(task.taskId, cleanController)
  }
  // info 无输出目录且启用清洗时，先输出到临时目录，再按原文件名搬回源目录
  const useTempOutput = Boolean(cleanModelConfig && tempDir && !task.outputDir)
  const effectiveOutputDir = useTempOutput ? path.join(tempDir as string, 'out') : task.outputDir
  const effectiveSources = [...task.sources]
  // info 临时源路径 → 原路径（结果归属还原用）
  const sourceMap = new Map<string, string>()
  // info 原路径（归一）→ 前置清洗结果
  const preCleanState = new Map<string, { stage: 'pre'; applied: boolean; error?: string }>()
  try {
    if (effectiveOutputDir) {
      await fs.mkdir(effectiveOutputDir, { recursive: true })
    }
    if (cleanModelConfig && tempDir) {
      for (let index = 0; index < effectiveSources.length; index += 1) {
        if (isTaskCancelled(task)) return
        if (decisions[index].stage !== 'pre') continue
        const original = effectiveSources[index]
        try {
          const cleaned = await preCleanSource({
            sourcePath: original,
            target: task.target,
            modelConfig: cleanModelConfig,
            tempDir,
            slot: index,
            ...(cleanController ? { signal: cleanController.signal } : {}),
          })
          if (cleaned.applied) effectiveSources[index] = cleaned.path
          preCleanState.set(path.resolve(original).toLowerCase(), {
            stage: 'pre',
            applied: cleaned.applied,
            ...(cleaned.error ? { error: cleaned.error } : {}),
          })
        } catch (error: unknown) {
          preCleanState.set(path.resolve(original).toLowerCase(), {
            stage: 'pre',
            applied: false,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }
      for (let index = 0; index < task.sources.length; index += 1) {
        sourceMap.set(path.resolve(effectiveSources[index]).toLowerCase(), task.sources[index])
      }
    }
    const args = buildConvertArgs({
      sources: effectiveSources,
      target: task.target,
      outputDir: effectiveOutputDir,
      quality: input.quality,
      extraArgs: input.extraArgs,
    })
    // info 执行期进度：按 CLI 逐文件 ok/fail 行实时回填
    task.progress = { completed: 0, total: task.sources.length }
    let streamStdout = ''
    let streamStderr = ''
    const updateProgress = (): void => {
      const completed = countCompletedSources(effectiveSources, streamStdout, streamStderr)
      if (completed > (task.progress?.completed ?? 0)) {
        task.progress = { completed, total: task.sources.length }
        emitFileeTaskChange(task)
      }
    }
    // info 先占位运行表，onSpawn 后替换为实际句柄（占位用最小对象，kill 由 cliProcess 兜底）
    const placeholder = { kill: () => false } as unknown as ChildProcess
    runningProcesses.set(task.taskId, placeholder)
    const { code, stdout, stderr } = await runCliProcess(cliPath, args, {
      timeoutMs: 30 * 60 * 1000,
      onSpawn: (child) => runningProcesses.set(task.taskId, child),
      onStdout: (chunk) => {
        streamStdout += chunk
        updateProgress()
      },
      onStderr: (chunk) => {
        streamStderr += chunk
        updateProgress()
      },
    })
    runningProcesses.delete(task.taskId)
    const parsed = parseConvertResults(effectiveSources, stdout, stderr, code)
    const results: FileeFileResult[] = []
    for (let index = 0; index < parsed.length; index += 1) {
      if (isTaskCancelled(task)) return
      const item = parsed[index]
      const mapped = sourceMap.get(path.resolve(item.source).toLowerCase()) ?? task.sources[index] ?? item.source
      let output = item.output
      // info 临时输出搬回源目录（保持原文件名）
      if (useTempOutput && output) {
        const finalPath = resolveDefaultOutputPath(mapped, output)
        await moveConvertedFile(output, finalPath)
        output = finalPath
      }
      let clean: FileeFileResult['clean'] = preCleanState.get(path.resolve(mapped).toLowerCase())
      if (cleanModelConfig && tempDir && output && !item.error && !isTaskCancelled(task)) {
        const decision = resolveFormatCleanStage({ sourcePath: mapped, target: task.target })
        if (decision.stage === 'post') {
          try {
            const post = await postCleanOutput({
              outputPath: output,
              sourcePath: mapped,
              target: task.target,
              modelConfig: cleanModelConfig,
              tempDir,
              slot: index,
              ...(cleanController ? { signal: cleanController.signal } : {}),
            })
            clean = { stage: 'post', applied: post.applied, ...(post.error ? { error: post.error } : {}) }
          } catch (error: unknown) {
            clean = {
              stage: 'post',
              applied: false,
              error: error instanceof Error ? error.message : String(error),
            }
          }
        }
      }
      results.push({
        ...item,
        source: mapped,
        ...(output ? { output } : {}),
        ...(clean ? { clean } : {}),
      })
    }
    task.results = results
    // info 取消竞态防护：进程被杀后取消方先行标记，此处不再覆盖
    if (isTaskCancelled(task)) return
    if (code === 0) {
      task.status = 'done'
    } else {
      task.status = 'error'
      task.error = `filee-cli exit ${code}`
    }
  } catch (error: unknown) {
    runningProcesses.delete(task.taskId)
    if (isTaskCancelled(task)) return
    task.status = 'error'
    task.error = error instanceof Error ? error.message : String(error)
  } finally {
    if (cleanController) {
      cleaningControllers.delete(task.taskId)
    }
    if (tempDir) {
      await removeCleanTempDir(tempDir)
    }
    if (!isTaskCancelled(task)) {
      task.finishedAt = Date.now()
      task.progress = {
        completed: task.results.filter((item) => Boolean(item.output) || Boolean(item.error)).length,
        total: task.sources.length,
      }
      aiLogger.info(`[filee] task ${task.taskId} finished: ${task.status}`)
      emitFileeTaskChange(task)
    }
  }
}

// info 提交 watch 常驻任务（文件夹监听，独立于转换队列）
export function submitFileeWatch(input: { folder: string; target: string; outputDir?: string; moveOriginals?: boolean }): FileeTask {
  const task: FileeTask = {
    taskId: nextTaskId(),
    kind: 'watch',
    status: 'running',
    sources: [input.folder],
    target: input.target,
    outputDir: input.outputDir,
    results: [],
    createdAt: Date.now(),
  }
  tasks.set(task.taskId, task)
  const cliPath = resolveFileeCliPath()
  if (!cliPath) {
    task.status = 'error'
    task.error = 'filee-cli not installed'
    return task
  }
  const args = buildConvertArgs({
    sources: [input.folder],
    target: input.target,
    outputDir: input.outputDir,
    extraArgs: input.moveOriginals ? ['--move-originals'] : [],
    watch: true,
  })
  try {
    // info 注入 IDE 内部下载代理，保证监听任务内的网络请求与设置页一致
    const child = spawn(cliPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: buildFileeCliEnv(),
    })
    watchProcesses.set(task.taskId, child)
    // info 持续消费输出防 pipe 缓冲阻塞（watch 长驻进程输出可能累积）
    child.stdout?.on('data', (chunk: Buffer) => {
      aiLogger.info(`[filee][watch:${task.taskId}] ${chunk.toString().trimEnd().slice(0, 500)}`)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      aiLogger.warn(`[filee][watch:${task.taskId}] ${chunk.toString().trimEnd().slice(0, 500)}`)
    })
    child.on('close', (code) => {
      // info 常驻进程退出：非用户取消则标记结束
      if (watchProcesses.has(task.taskId)) {
        watchProcesses.delete(task.taskId)
        if (task.status === 'running') {
          task.status = code === 0 ? 'done' : 'error'
          task.error = code === 0 ? undefined : `filee watch exit ${code}`
          task.finishedAt = Date.now()
        }
      }
    })
    child.on('error', (error) => {
      if (watchProcesses.has(task.taskId)) {
        watchProcesses.delete(task.taskId)
        task.status = 'error'
        task.error = error.message
        task.finishedAt = Date.now()
      }
    })
  } catch (error: unknown) {
    task.status = 'error'
    task.error = error instanceof Error ? error.message : String(error)
  }
  return task
}

// info CLI 输出路径尾部附加的非路径说明（如缺字体告警），需剥离后再作为产物路径
const OUTPUT_TRAILING_NOTE_RE = /\s+\(missing fonts:[^()]*\)\s*$/i

// info 清洗 ok 行箭头后的输出路径
function cleanConvertOutput(raw: string): string {
  return raw.replace(OUTPUT_TRAILING_NOTE_RE, '').trim()
}

// info 从 CLI 输出解析逐文件结果（纯函数便于测试）
// info 实测 stdout 口径：`ok    <源> -> <输出>` / `fail  <源>: <原因>`，行级判定而非整体退出码
export function parseConvertResults(
  sources: string[],
  stdout: string,
  stderr: string,
  code: number,
): FileeFileResult[] {
  const results: FileeFileResult[] = []
  const lines = [...stdout.split(/\r?\n/), ...stderr.split(/\r?\n/)].map((l) => l.trim()).filter(Boolean)
  for (const source of sources) {
    // info 行级匹配：ok 行含源路径取箭头后的输出；fail 行含源路径取冒号后的原因
    const sourceBase = path.basename(source)
    const okLine = lines.find((l) => l.startsWith('ok') && l.includes(sourceBase))
    const failLine = lines.find((l) => l.startsWith('fail') && l.includes(sourceBase))
    if (okLine) {
      // info 输出路径取 `->` 之后
      const arrowIdx = okLine.indexOf('->')
      results.push({
        source,
        output: arrowIdx >= 0 ? cleanConvertOutput(okLine.slice(arrowIdx + 2)) : undefined,
      })
    } else if (failLine) {
      // info 失败原因取冒号之后
      const colonIdx = failLine.indexOf(':')
      results.push({
        source,
        error: colonIdx >= 0 ? failLine.slice(colonIdx + 1).trim() : `conversion failed (exit ${code})`,
      })
    } else {
      // info 无行级信息时按整体退出码兜底
      results.push({
        source,
        output: code === 0 ? undefined : undefined,
        error: code === 0 ? undefined : `conversion failed (exit ${code})`,
      })
    }
  }
  return results
}

// info 任务状态导出（UI/工具侧展示用）
export function fileeTaskStatusText(status: FileeTaskStatus): string {
  switch (status) {
    case 'queued':
      return '排队中'
    case 'running':
      return '执行中'
    case 'done':
      return '已完成'
    case 'error':
      return '失败'
    case 'cancelled':
      return '已取消'
  }
}
