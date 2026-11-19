/**
 * 下载中心适配器测试：aria2 任务进度、完成落盘与取消。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** 任务状态序列（每次 tellStatus 取一项，最后重复） */
let mockStatuses: Array<Record<string, unknown>> = []
/** 伪造任务落盘目录 */
let mockTaskDir = ''
/** 伪造任务文件名 */
let mockTaskOut = ''
/** 强制移除调用记录 */
const mockForceRemoveTask = jest.fn(async () => undefined)
/** 任务提交调用记录 */
const mockAddUri = jest.fn(
	async (params: { outs?: string[]; options?: Record<string, unknown> }) => {
		mockTaskDir = String(params.options?.dir ?? '')
		mockTaskOut = String(params.outs?.[0] ?? '')
		return ['gid-1']
	},
)

/** 伪造 aria2 客户端 */
const mockEngine = {
	client: {},
	addUri: mockAddUri,
	forceRemoveTask: mockForceRemoveTask,
	fetchTaskItem: jest.fn(async () => {
		const next = mockStatuses.length > 1 ? mockStatuses.shift() ?? mockStatuses[0] : mockStatuses[0]
		if (next?.status === 'complete') {
			await fs.promises.mkdir(mockTaskDir, { recursive: true })
			await fs.promises.writeFile(path.join(mockTaskDir, mockTaskOut), 'hello')
		}
		return next
	}),
}

jest.mock('../../../aria2/Aria2Application', () => ({
	Aria2Application: { engineClient: null },
}))

import { Aria2Application } from '../../../aria2/Aria2Application'
import { DownloadCenterAbortedError, aria2DownloadToFile } from '../aria2Download'

describe('aria2DownloadToFile', () => {
	/** 临时目录 */
	let tempDir = ''

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aria2-download-test-'))
		Aria2Application.engineClient = mockEngine as unknown as typeof Aria2Application.engineClient
		mockStatuses = []
		mockTaskDir = ''
		mockTaskOut = ''
		mockForceRemoveTask.mockClear()
		mockAddUri.mockClear()
	})

	afterEach(() => {
		fs.rmSync(tempDir, { recursive: true, force: true })
	})

	it('提交任务后按 aria2 状态上报进度并落盘', async () => {
		mockStatuses = [
			{ status: 'active', completedLength: '2', totalLength: '5', downloadSpeed: '10' },
			{ status: 'complete', completedLength: '5', totalLength: '5', downloadSpeed: '0' },
		]
		const dest = path.join(tempDir, 'out.bin')
		const progress: Array<{ percent: number; loaded: number }> = []

		const result = await aria2DownloadToFile({
			urls: ['https://example.com/file.bin'],
			dest,
			onProgress: (p) => progress.push({ percent: p.percent, loaded: p.loaded }),
		})

		expect(result.url).toBe('https://example.com/file.bin')
		expect(fs.readFileSync(dest, 'utf8')).toBe('hello')
		expect(progress.some((p) => p.loaded === 2 && p.percent === 40)).toBe(true)
		expect(progress.at(-1)?.percent).toBe(100)
	})

	it('取消信号触发时强制移除任务并抛取消错误', async () => {
		mockStatuses = [{ status: 'active', completedLength: '0', totalLength: '5', downloadSpeed: '0' }]
		const controller = new AbortController()
		const dest = path.join(tempDir, 'out.bin')
		const promise = aria2DownloadToFile({
			urls: ['https://example.com/file.bin'],
			dest,
			signal: controller.signal,
		})
		setTimeout(() => controller.abort(), 10)

		await expect(promise).rejects.toBeInstanceOf(DownloadCenterAbortedError)
		expect(mockForceRemoveTask).toHaveBeenCalled()
	})
})
