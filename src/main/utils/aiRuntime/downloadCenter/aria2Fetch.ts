/**
 * 下载中心 fetch 适配
 *
 * 口径：
 * - 以流式方式返回 aria2 正在写入的临时文件，兼容 transformers 等库的进度读取；
 * - Range 请求等待任务完成后返回切片，兼容续传；
 * - 引擎不可用时回退到调用方提供的直连 fetch。
 */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource'
import type { DownloadTaskGroupMeta } from '../../../../shared/download/taskGroup'
import {
	DownloadCenterAbortedError,
	DownloadCenterUnavailableError,
	ensureDownloadCenterReady,
	POLL_INTERVAL_MS,
	cancelTask,
	delay,
	readTaskStatus,
	resolveEngine,
	startAria2Task,
	waitForTask,
} from './aria2Task'
import {
	READ_CHUNK_BYTES,
	readSlice,
	waitForInitialData,
} from './aria2FetchInitialData'

/** 确保目录存在 */
async function ensureDir(dir: string): Promise<void> {
	await fs.promises.mkdir(dir, { recursive: true })
}

/** 根据扩展名推断 Content-Type */
function contentTypeFor(file: string): string {
	const ext = path.extname(file).toLowerCase()
	if (ext === '.json') return 'application/json'
	if (ext === '.txt' || ext === '.md') return 'text/plain; charset=utf-8'
	if (ext === '.wav') return 'audio/wav'
	return 'application/octet-stream'
}

/** 解析 Range 请求头 */
function parseRange(headers?: HeadersInit): { start: number; end?: number } | null {
	const entries = headers instanceof Headers ? [...headers.entries()] : Object.entries(headers ?? {})
	const raw = entries.find(([name]) => name.toLowerCase() === 'range')?.[1]
	if (typeof raw !== 'string') return null
	const match = /^bytes=(\d+)-(\d*)$/i.exec(raw.trim())
	if (!match) return null
	const start = Number(match[1])
	const end = match[2] ? Number(match[2]) : undefined
	return { start, ...(end !== undefined ? { end } : {}) }
}

async function removeTempDir(dir: string): Promise<void> {
	await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined)
}

/**
 * 创建 aria2 驱动的 fetch（供 transformers 等库使用）
 * - 无 Range 时边下载边流式返回，进度与下载中心一致；
 * - 有 Range 时等待任务完成后返回对应切片，兼容续传；
 * - 下载中心不可用时回退到直连 fetch。
 */
export function createAria2Fetch(
	fallback: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
	options: {
		source?: DownloadTaskSourceId
		group?: DownloadTaskGroupMeta
		requireDownloadCenter?: boolean
	} = {},
) {
	return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
		const method = (init?.method ?? 'GET').toUpperCase()
		if (method !== 'GET' || !/^https?:/i.test(url)) {
			return fallback(input, init)
		}
		const engine = options.requireDownloadCenter
			? await ensureDownloadCenterReady().catch((error: unknown) => {
					throw error instanceof DownloadCenterUnavailableError
						? error
						: new DownloadCenterUnavailableError('下载中心未就绪', { cause: error })
				})
			: await resolveEngine()
		if (!engine) {
			return fallback(input, init)
		}
		const hash = createHash('sha256').update(url).digest('hex')
		const tempDir = path.join(os.tmpdir(), 'yuna-download-center-fetch', hash)
		const out = path.basename(new URL(url).pathname) || 'download'
		const dest = path.join(tempDir, out)
		await ensureDir(tempDir)
		const range = parseRange(init?.headers)
		try {
			if (fs.existsSync(dest) && !fs.existsSync(`${dest}.aria2`)) {
				const stat = await fs.promises.stat(dest)
				if (stat.size > 0 && !range) {
					return new Response(await fs.promises.readFile(dest), {
						status: 200,
						headers: { 'content-type': contentTypeFor(dest), 'content-length': String(stat.size) },
					}) as Response
				}
			}
			const { gid } = await startAria2Task({
				url,
				dir: tempDir,
				out,
				headers: init?.headers,
				...(options.source ? { source: options.source } : {}),
				...(options.group ? { group: options.group } : {}),
			})
			if (range) {
				await waitForTask({ engine, gid, signal: init?.signal ?? undefined })
				const stat = await fs.promises.stat(dest)
				const start = range.start
				const end = range.end ?? stat.size - 1
				const slice = await readSlice(dest, start, end)
				await removeTempDir(tempDir)
				return new Response(slice.buffer as ArrayBuffer, {
					status: 206,
					headers: {
						'content-type': contentTypeFor(dest),
						'content-length': String(slice.length),
						'content-range': `bytes ${start}-${end}/${stat.size}`,
					},
				}) as Response
			}
			const initialData = await waitForInitialData({
				engine,
				gid,
				dest,
				signal: init?.signal ?? undefined,
			})
			if (initialData.complete) {
				await removeTempDir(tempDir)
				const body = new Uint8Array(initialData.complete).buffer as ArrayBuffer
				return new Response(body, {
					status: 200,
					headers: {
						'content-type': contentTypeFor(dest),
						'content-length': String(initialData.complete.length),
					},
				}) as Response
			}
			let prefix = initialData.prefix
			let offset = prefix?.length ?? 0
			const stream = new ReadableStream<Uint8Array>({
				async pull(controller) {
					try {
						if (prefix) {
							const chunk = prefix
							prefix = null
							controller.enqueue(chunk)
							return
						}
						for (;;) {
							if (init?.signal?.aborted) {
								await cancelTask(engine, gid)
								controller.error(new DownloadCenterAbortedError())
								await removeTempDir(tempDir)
								return
							}
							// eslint-disable-next-line no-await-in-loop
							const snapshot = await readTaskStatus(engine, gid)
							if (!snapshot) {
								controller.error(new Error('下载中心任务状态丢失'))
								return
							}
							if (snapshot.status === 'error' || snapshot.status === 'removed') {
								controller.error(new Error(snapshot.error ?? '下载中心任务失败'))
								return
							}
							// eslint-disable-next-line no-await-in-loop
							const stat = await fs.promises.stat(dest).catch(() => null)
							const available = stat?.size ?? 0
							if (available > offset) {
								const end = Math.min(available - 1, offset + READ_CHUNK_BYTES - 1)
								// eslint-disable-next-line no-await-in-loop
								const chunk = await readSlice(dest, offset, end)
								offset = end + 1
								controller.enqueue(chunk)
								return
							}
							if (snapshot.status === 'complete') {
								controller.close()
								await removeTempDir(tempDir)
								return
							}
							// eslint-disable-next-line no-await-in-loop
							await delay(POLL_INTERVAL_MS, init?.signal ?? undefined)
						}
					} catch (error) {
						controller.error(error)
					}
				},
				cancel() {
					void cancelTask(engine, gid)
					void removeTempDir(tempDir)
				},
			})
			const length =
				initialData.total && initialData.total > 0 ? String(initialData.total) : undefined
			return new Response(stream, {
				status: 200,
				headers: {
					'content-type': contentTypeFor(dest),
					...(length ? { 'content-length': length } : {}),
				},
			}) as Response
		} catch (error) {
			cleanupTempDir(tempDir)
			if (init?.signal?.aborted || options.requireDownloadCenter) {
				throw error
			}
			// info 引擎不可用/镜像失败/任务失败时回退直连下载
			return fallback(input, init)
		}
	}
}

/** 兜底清理临时目录 */
function cleanupTempDir(dir: string): void {
	void removeTempDir(dir)
}
