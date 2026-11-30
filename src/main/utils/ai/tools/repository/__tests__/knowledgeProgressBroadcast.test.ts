// info 知识库进度广播测试：进度监听转窗口推送、销毁窗口跳过、幂等挂接

import { BrowserWindow } from 'electron';

import { IpcMainKey } from '../../../../../consts';
import {
	disposeKnowledgeProgressBroadcast,
	initKnowledgeProgressBroadcast,
} from '../knowledgeProgressBroadcast';
import { jobManager } from '../JobManager';

// info 用 jest.fn 替换 JobManager 进度订阅，避免真实任务状态依赖
jest.mock('../JobManager', () => ({
	jobManager: { onProgress: jest.fn() },
}));

/** 假窗口（可销毁并记录发送） */
function fakeWindow(destroyed = false) {
	return {
		isDestroyed: () => destroyed,
		webContents: {
			isDestroyed: () => destroyed,
			send: jest.fn(),
		},
	};
}

/** 捕获的进度监听器 */
let capturedListener: ((progress: unknown) => void) | undefined;

describe('knowledgeProgressBroadcast', () => {
	beforeEach(() => {
		capturedListener = undefined;
		(jobManager.onProgress as jest.Mock).mockReset();
		(jobManager.onProgress as jest.Mock).mockImplementation(
			(listener: (progress: unknown) => void) => {
				capturedListener = listener;
				return jest.fn();
			},
		);
	});

	afterEach(() => {
		disposeKnowledgeProgressBroadcast();
		jest.restoreAllMocks();
	});

	it('进度变化广播到全部存活窗口，销毁窗口跳过', () => {
		const alive = fakeWindow();
		const dead = fakeWindow(true);
		jest
			.spyOn(BrowserWindow, 'getAllWindows')
			.mockReturnValue([alive, dead] as unknown as BrowserWindow[]);

		initKnowledgeProgressBroadcast();
		const progress = { jobId: 'job-1', baseId: 38, status: 'running', progress: 50 };
		capturedListener?.(progress);

		expect(alive.webContents.send).toHaveBeenCalledWith(
			IpcMainKey.KnowledgeProgressChanged,
			progress,
		);
		expect(dead.webContents.send).not.toHaveBeenCalled();
	});

	it('重复挂接只订阅一次，销毁后解除订阅', () => {
		const unsubscribe = jest.fn();
		(jobManager.onProgress as jest.Mock).mockImplementation(
			(listener: (progress: unknown) => void) => {
				capturedListener = listener;
				return unsubscribe;
			},
		);

		initKnowledgeProgressBroadcast();
		initKnowledgeProgressBroadcast();
		expect(jobManager.onProgress).toHaveBeenCalledTimes(1);

		disposeKnowledgeProgressBroadcast();
		expect(unsubscribe).toHaveBeenCalledTimes(1);

		// info 销毁后可重新挂接
		initKnowledgeProgressBroadcast();
		expect(jobManager.onProgress).toHaveBeenCalledTimes(2);
	});
});
