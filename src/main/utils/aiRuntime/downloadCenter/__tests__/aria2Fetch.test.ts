/** @jest-environment node */

/**
 * 下载中心 fetch：aria2 在返回流前失败时回退直连。
 */

/** aria2 任务状态 */
let mockStatus: Record<string, unknown> = {
	status: 'error',
	errorCode: '1',
	errorMessage: 'SSL/TLS handshake failure',
}

/** 强制移除任务调用记录 */
const mockForceRemoveTask = jest.fn(async () => undefined)

/** 模拟 aria2 客户端 */
const mockEngine = {
	client: {},
	addUri: jest.fn(async () => ['gid-fetch-1']),
	forceRemoveTask: mockForceRemoveTask,
	fetchTaskItem: jest.fn(async () => mockStatus),
}

jest.mock('../../../aria2/Aria2Application', () => ({
	Aria2Application: { engineClient: null },
}))

import { Aria2Application } from '../../../aria2/Aria2Application'
import { createAria2Fetch } from '../aria2Fetch'

describe('createAria2Fetch', () => {
	beforeEach(() => {
		mockStatus = {
			status: 'error',
			errorCode: '1',
			errorMessage: 'SSL/TLS handshake failure',
		}
		mockForceRemoveTask.mockClear()
		Aria2Application.engineClient =
			mockEngine as unknown as typeof Aria2Application.engineClient
	})

	afterEach(() => {
		Aria2Application.engineClient = undefined
	})

	it('aria2 任务在首个字节前失败时回退直连 fetch', async () => {
		const fallback = jest.fn(async () => new Response('fallback-body'))
		const fetchImpl = createAria2Fetch(fallback)

		const response = await fetchImpl('https://example.com/model.bin')

		expect(await response.text()).toBe('fallback-body')
		expect(fallback).toHaveBeenCalledWith(
			'https://example.com/model.bin',
			undefined,
		)
		expect(mockForceRemoveTask).toHaveBeenCalledWith({ gid: 'gid-fetch-1' })
	})
})
