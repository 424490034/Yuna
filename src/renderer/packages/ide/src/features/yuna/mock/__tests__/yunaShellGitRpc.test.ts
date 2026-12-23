// src/renderer/packages/ide/src/features/yuna/mock/__tests__/yunaShellGitRpc.test.ts
// info yunaShellMock Git RPC 契约测试：提交等长耗时命令不设固定超时，与主进程 git 等待语义一致
import { createYunaShellMock } from '../../../../../../agent-chat/src/mock/yunaShellMock';

/** axiosInstance mock：post 行为由用例定制 */
const mockPost = jest.fn();

// info mock axiosInstance（postNodeServer 依赖，测试中仅验证转发 URL/超时配置与降级语义）
jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
	axiosInstance: { post: (...args: unknown[]) => mockPost(...args) },
}));

/** 注入平台 electron 环境（getPlatformElectron 判定依据） */
const installPlatformElectron = (): void => {
	(window as unknown as { electron?: unknown }).electron = {
		ipcRenderer: {
			invokeMessage: jest.fn(),
			sendMessage: jest.fn(),
			on: jest.fn(),
			off: jest.fn(),
		},
	};
};

describe('yunaShellMock Git RPC 超时语义', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		delete (window as unknown as { electron?: unknown }).electron;
	});

	afterEach(() => {
		delete (window as unknown as { electron?: unknown }).electron;
	});

	it('git:commit 转发 Git RPC 时显式不设固定超时（timeout: 0）', async () => {
		installPlatformElectron();
		mockPost.mockResolvedValue({ data: { ok: true } });

		const shell = createYunaShellMock();
		const result = (await shell.invoke('git:commit', 'feat: slow hook', {}, 'main')) as { ok?: boolean };

		expect(mockPost).toHaveBeenCalledTimes(1);
		expect(mockPost).toHaveBeenCalledWith(
			'/ide/git/rpc',
			expect.objectContaining({
				action: 'git:commit',
				args: ['feat: slow hook', {}, 'main'],
			}),
			{ timeout: 0 }
		);
		expect(result).toEqual({ ok: true });
	});

	it('提交请求等待主进程返回后才判定结果，不按默认超时提前降级', async () => {
		installPlatformElectron();
		// info 模拟主进程延迟返回：调用方必须等待 resolve，而不是在请求未完成时按超时降级
		mockPost.mockImplementation(
			() =>
				new Promise((resolve) => {
					setTimeout(() => resolve({ data: { ok: true } }), 20);
				})
		);

		const shell = createYunaShellMock();
		const result = (await shell.invoke('git:commit', 'fix: long running hook', {}, 'main')) as {
			ok?: boolean;
			error?: string;
		};

		expect(result).toEqual({ ok: true });
		expect(mockPost).toHaveBeenCalledWith('/ide/git/rpc', expect.anything(), { timeout: 0 });
	});

	it('Git 服务确实不可达时仍降级为 ide-git-service-unreachable', async () => {
		installPlatformElectron();
		mockPost.mockRejectedValue(new Error('network down'));

		const shell = createYunaShellMock();
		const result = (await shell.invoke('git:status')) as { ok?: boolean; error?: string };

		expect(result).toEqual({ ok: false, error: 'ide-git-service-unreachable' });
	});
});
