/**
 * 下载中心 fetch 首字节探测
 *
 * 口径：
 * - 在返回流前确认 aria2 已产生数据，避免任务失败后流无法回退；
 * - 首字节前失败或超时交由调用方回退直连 fetch。
 */

import fs from 'node:fs'

import {
	DownloadCenterAbortedError,
	POLL_INTERVAL_MS,
	cancelTask,
	delay,
	readTaskStatus,
	resolveEngine,
} from './aria2Task'

/** 单次读取块大小 */
export const READ_CHUNK_BYTES = 1024 * 1024

/** 首个字节等待上限（毫秒） */
const FIRST_BYTE_TIMEOUT_MS = 20_000

/** 读取文件指定区间并返回 Uint8Array */
export async function readSlice(
	file: string,
	start: number,
	end?: number,
): Promise<Uint8Array> {
	const stat = await fs.promises.stat(file)
	const finalEnd = Math.min(end ?? stat.size - 1, stat.size - 1)
	if (start > finalEnd) return new Uint8Array(0)
	const handle = await fs.promises.open(file, 'r')
	try {
		const length = finalEnd - start + 1
		const buffer = Buffer.alloc(length)
		await handle.read(buffer, 0, length, start)
		return new Uint8Array(buffer)
	} finally {
		await handle.close()
	}
}

/** 等待 aria2 出现首个字节；失败或超时由调用方回退直连 */
export async function waitForInitialData(params: {
	engine: NonNullable<Awaited<ReturnType<typeof resolveEngine>>>
	gid: string
	dest: string
	signal?: AbortSignal
}): Promise<{ prefix: Uint8Array | null; total?: number; complete?: Uint8Array }> {
	const { engine, gid, dest, signal } = params
	const deadline = Date.now() + FIRST_BYTE_TIMEOUT_MS
	for (;;) {
		if (signal?.aborted) {
			await cancelTask(engine, gid)
			throw new DownloadCenterAbortedError()
		}
		// eslint-disable-next-line no-await-in-loop
		const snapshot = await readTaskStatus(engine, gid)
		if (!snapshot) throw new Error('下载中心任务状态丢失')
		if (snapshot.status === 'error' || snapshot.status === 'removed') {
			await cancelTask(engine, gid)
			throw new Error(snapshot.error ?? '下载中心任务失败')
		}
		// eslint-disable-next-line no-await-in-loop
		const stat = await fs.promises.stat(dest).catch(() => null)
		if (snapshot.status === 'complete') {
			if (!stat || stat.size <= 0) throw new Error('下载中心任务完成但文件为空')
			return {
				prefix: null,
				total: snapshot.total,
				complete: await fs.promises.readFile(dest),
			}
		}
		if (stat && stat.size > 0) {
			const end = Math.min(stat.size - 1, READ_CHUNK_BYTES - 1)
			return { prefix: await readSlice(dest, 0, end), total: snapshot.total }
		}
		if (Date.now() >= deadline) {
			await cancelTask(engine, gid)
			throw new Error('下载中心首字节超时')
		}
		// eslint-disable-next-line no-await-in-loop
		await delay(POLL_INTERVAL_MS, signal)
	}
}
