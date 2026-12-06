/**
 * 下载中心 aria2 任务原语
 *
 * 口径：
 * - 任务提交、状态轮询、进度换算与取消集中在此；
 * - 进度字段直接来自 aria2 tellStatus，供 IDE 与下载中心共用。
 */

import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource'
import type { DownloadTaskGroupMeta } from '../../../../shared/download/taskGroup'
import type EngineClient from '../../aria2/core/EngineClient'
import { registerTaskSource } from '../../aria2/taskSourceRegistry'
import { getDownloadGroup } from './downloadGroup'

/** 下载中心进度（与 IDE 侧进度展示同口径） */
export interface Aria2DownloadProgress {
	/** 已下载字节 */
	loaded: number
	/** 总字节（未知时缺省） */
	total?: number
	/** 百分比 0-100 */
	percent: number
	/** 实时速度（字节/秒） */
	bytesPerSecond?: number
	/** 预计剩余秒数 */
	etaSeconds?: number
}

/** aria2 任务状态快照 */
interface Aria2TaskSnapshot {
	/** 任务状态 */
	status: string
	/** 已下载字节 */
	loaded: number
	/** 总字节（未知为 0） */
	total: number
	/** 实时速度 */
	speed: number
	/** 错误信息 */
	error?: string
}

/** 下载中心不可用（调用方应回退直连下载） */
export class DownloadCenterUnavailableError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options)
		this.name = 'DownloadCenterUnavailableError'
	}
}

/** 下载中心任务被取消 */
export class DownloadCenterAbortedError extends Error {
	constructor() {
		super('download cancelled')
		this.name = 'DownloadCenterAbortedError'
	}
}

/** 等待间隔（毫秒） */
export const POLL_INTERVAL_MS = 250

/** 延迟并支持取消 */
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
	if (signal?.aborted) return Promise.reject(new DownloadCenterAbortedError())
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort)
			resolve()
		}, ms)
		const onAbort = (): void => {
			clearTimeout(timer)
			reject(new DownloadCenterAbortedError())
		}
		signal?.addEventListener('abort', onAbort, { once: true })
	})
}

/** 动态获取 aria2 引擎客户端（避免测试环境加载 Electron） */
export async function resolveEngine(): Promise<EngineClient | null> {
	try {
		const { Aria2Application } = await import('../../aria2/Aria2Application')
		const engine = Aria2Application.engineClient
		if (!engine?.client) return null
		return engine
	} catch {
		return null
	}
}

/** 下载中心就绪等待重试次数 */
const READY_RETRIES = 3

/** 下载中心就绪等待间隔（毫秒） */
const READY_RETRY_DELAY_MS = 2000

/**
 * 确保下载中心已就绪：必要时补充启动引擎并等待 RPC 可用
 * @returns 可用的 aria2 引擎客户端
 * @throws DownloadCenterUnavailableError 重试后仍不可用
 */
export async function ensureDownloadCenterReady(): Promise<EngineClient> {
	const existing = await resolveEngine()
	if (existing) return existing
	for (let attempt = 1; attempt <= READY_RETRIES; attempt += 1) {
		try {
			const { Aria2Application } = await import('../../aria2/Aria2Application')
			if (!Aria2Application.engineClient) {
				await Aria2Application.initEngineClientWhenReady()
			}
			if (!Aria2Application.engineClient) {
				await Aria2Application.startEngine()
				await Aria2Application.initEngineClientWhenReady()
			}
		} catch {
			// info 应用尚未完成初始化时继续等待重试
		}
		const ready = await resolveEngine()
		if (ready) return ready
		if (attempt < READY_RETRIES) {
			await new Promise((resolve) => setTimeout(resolve, READY_RETRY_DELAY_MS))
		}
	}
	throw new DownloadCenterUnavailableError('下载中心未就绪，请稍后重试')
}

/** 数值转字符串再转数字，非法回落 0 */
function toNumber(value: unknown): number {
	const num = Number(value)
	return Number.isFinite(num) && num > 0 ? num : 0
}

/** 归一化 aria2 tellStatus 结果 */
function normalizeStatus(raw: unknown): Aria2TaskSnapshot {
	const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
	const errorCode = toNumber(record.errorCode)
	const errorMessage = typeof record.errorMessage === 'string' ? record.errorMessage : ''
	return {
		status: typeof record.status === 'string' ? record.status : 'unknown',
		loaded: toNumber(record.completedLength),
		total: toNumber(record.totalLength),
		speed: toNumber(record.downloadSpeed),
		error: errorMessage || (errorCode > 0 ? `aria2 error ${errorCode}` : undefined),
	}
}

/** 读取 aria2 任务状态 */
export async function readTaskStatus(engine: EngineClient, gid: string): Promise<Aria2TaskSnapshot | null> {
	const raw = await engine.fetchTaskItem({
		gid,
		keys: [
			'status',
			'completedLength',
			'totalLength',
			'downloadSpeed',
			'errorCode',
			'errorMessage',
		],
	})
	return raw ? normalizeStatus(raw) : null
}

/** 计算进度 */
function toProgress(snapshot: Aria2TaskSnapshot): Aria2DownloadProgress {
	const percent = snapshot.total > 0 ? Math.min(100, Math.round((snapshot.loaded / snapshot.total) * 100)) : 0
	const etaSeconds =
		snapshot.speed > 0 && snapshot.total > snapshot.loaded
			? Math.max(0, Math.round((snapshot.total - snapshot.loaded) / snapshot.speed))
			: undefined
	return {
		loaded: snapshot.loaded,
		...(snapshot.total > 0 ? { total: snapshot.total } : {}),
		percent,
		...(snapshot.speed > 0 ? { bytesPerSecond: snapshot.speed } : {}),
		...(etaSeconds !== undefined ? { etaSeconds } : {}),
	}
}

/** 请求头转 aria2 header 行 */
function buildHeaderLines(headers?: HeadersInit): string[] {
	if (!headers) return []
	const entries = headers instanceof Headers ? [...headers.entries()] : Object.entries(headers)
	return entries
		.filter(([, value]) => typeof value === 'string' && value.length > 0)
		.map(([name, value]) => `${name}: ${value}`)
}

/** 提交 aria2 下载任务 */
export async function startAria2Task(params: {
	url: string
	dir: string
	out: string
	headers?: HeadersInit
	source?: DownloadTaskSourceId
	group?: DownloadTaskGroupMeta
}): Promise<{ engine: EngineClient; gid: string }> {
	const engine = await resolveEngine()
	if (!engine) {
		throw new DownloadCenterUnavailableError('下载中心未就绪')
	}
	const headerLines = buildHeaderLines(params.headers)
	const gids = await engine.addUri({
		uris: [params.url],
		outs: [params.out],
		options: {
			dir: params.dir,
			'auto-file-renaming': 'false',
			'allow-overwrite': 'true',
			continue: 'true',
			'remote-time': 'true',
			'max-tries': '1',
			...(headerLines.length > 0 ? { header: headerLines } : {}),
		},
	})
	const gid = gids[0]
	if (!gid) {
		throw new DownloadCenterUnavailableError('下载中心未返回任务 ID')
	}
	if (params.source) {
		registerTaskSource(gid, params.source, params.group ?? getDownloadGroup())
	}
	return { engine, gid }
}

/** 取消 aria2 任务 */
export async function cancelTask(engine: EngineClient, gid: string): Promise<void> {
	try {
		await engine.forceRemoveTask({ gid })
	} catch {
		// info 任务可能已结束
	}
}

/** 等待 aria2 任务完成并持续上报进度 */
export async function waitForTask(params: {
	engine: EngineClient
	gid: string
	signal?: AbortSignal
	onProgress?: (progress: Aria2DownloadProgress) => void
}): Promise<Aria2TaskSnapshot> {
	const { engine, gid, signal, onProgress } = params
	for (;;) {
		if (signal?.aborted) {
			await cancelTask(engine, gid)
			throw new DownloadCenterAbortedError()
		}
		// eslint-disable-next-line no-await-in-loop
		const snapshot = await readTaskStatus(engine, gid)
		if (!snapshot) {
			throw new Error('下载中心任务状态丢失')
		}
		onProgress?.(toProgress(snapshot))
		if (snapshot.status === 'complete') {
			return snapshot
		}
		if (snapshot.status === 'error' || snapshot.status === 'removed') {
			throw new Error(snapshot.error ?? `下载中心任务失败：${snapshot.status}`)
		}
		try {
			// eslint-disable-next-line no-await-in-loop
			await delay(POLL_INTERVAL_MS, signal)
		} catch (error) {
			await cancelTask(engine, gid)
			throw error
		}
	}
}
