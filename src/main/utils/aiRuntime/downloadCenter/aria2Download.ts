/**
 * 下载中心单文件下载
 *
 * 口径：
 * - 文件直接落到目标路径，进度与下载中心任务同口径；
 * - 引擎不可用或任务失败时由上层回退直连下载。
 */

import fs from 'node:fs'
import path from 'node:path'

import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource'
import type { DownloadTaskGroupMeta } from '../../../../shared/download/taskGroup'
import {
	DownloadCenterAbortedError,
	startAria2Task,
	waitForTask,
	type Aria2DownloadProgress,
} from './aria2Task'

export {
	DownloadCenterAbortedError,
	DownloadCenterUnavailableError,
} from './aria2Task'
export type { Aria2DownloadProgress } from './aria2Task'

/** 确保目录存在 */
async function ensureDir(dir: string): Promise<void> {
	await fs.promises.mkdir(dir, { recursive: true })
}

/**
 * 通过下载中心下载到指定文件（多镜像顺序尝试）
 * @param params URL 列表、目标路径、请求头、取消信号、进度与最小字节数
 * @returns 实际成功的 URL 与下载字节数
 */
export async function aria2DownloadToFile(params: {
	urls: readonly string[]
	dest: string
	headers?: HeadersInit
	signal?: AbortSignal
	onProgress?: (progress: Aria2DownloadProgress) => void
	minBytes?: number
	source?: DownloadTaskSourceId
	group?: DownloadTaskGroupMeta
}): Promise<{ url: string; loaded: number; total?: number }> {
	const dir = path.dirname(params.dest)
	const out = path.basename(params.dest)
	await ensureDir(dir)
	// info 没有 aria2 控制文件的同名文件视为无效残留，避免阻止任务创建
	if (fs.existsSync(params.dest) && !fs.existsSync(`${params.dest}.aria2`)) {
		await fs.promises.rm(params.dest, { force: true })
	}
	let lastError: unknown
	for (const url of params.urls) {
		if (params.signal?.aborted) {
			throw new DownloadCenterAbortedError()
		}
		try {
			// eslint-disable-next-line no-await-in-loop
			const { engine, gid } = await startAria2Task({
				url,
				dir,
				out,
				headers: params.headers,
				...(params.source ? { source: params.source } : {}),
				...(params.group ? { group: params.group } : {}),
			})
			// eslint-disable-next-line no-await-in-loop
			const snapshot = await waitForTask({
				engine,
				gid,
				signal: params.signal,
				onProgress: params.onProgress,
			})
			const stat = await fs.promises.stat(params.dest)
			if (!stat.isFile() || stat.size === 0) {
				throw new Error('下载文件为空')
			}
			if (params.minBytes && stat.size < params.minBytes) {
				throw new Error(`下载文件过小（${stat.size}/${params.minBytes}）`)
			}
			params.onProgress?.({
				loaded: snapshot.loaded || stat.size,
				total: snapshot.total || stat.size,
				percent: 100,
			})
			return {
				url,
				loaded: snapshot.loaded || stat.size,
				...(snapshot.total > 0 ? { total: snapshot.total } : {}),
			}
		} catch (error) {
			if (error instanceof DownloadCenterAbortedError) {
				throw error
			}
			lastError = error
			// info 保留 .aria2 控制文件供下一个镜像续传
		}
	}
	throw lastError instanceof Error ? lastError : new Error('下载中心下载失败')
}
