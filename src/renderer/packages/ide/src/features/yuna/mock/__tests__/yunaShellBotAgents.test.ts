// src/renderer/packages/ide/src/features/yuna/mock/__tests__/yunaShellBotAgents.test.ts
// info yunaShellMock settings:listBotAgents 通道契约测试：平台环境转发设置域扩展 RPC、服务不可达降级与浏览器环境空降级
import { createYunaShellMock } from '../../../../../../agent-chat/src/mock/yunaShellMock';

/** axiosInstance mock：post 行为由用例定制 */
const mockPost = jest.fn();

// info mock axiosInstance（postNodeServer 依赖，测试中仅验证转发 URL/载荷与降级语义）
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

describe('yunaShellMock settings:listBotAgents', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		delete (window as unknown as { electron?: unknown }).electron;
	});

	afterEach(() => {
		delete (window as unknown as { electron?: unknown }).electron;
	});

	it('平台环境：转发 /ide/settings-actions/rpc 并透传 action 与 payload', async () => {
		installPlatformElectron();
		mockPost.mockResolvedValue({ data: { ok: true, agents: [{ id: 'agent-1', name: '主 Agent' }] } });

		const shell = createYunaShellMock();
		const result = (await shell.invoke('settings:listBotAgents', {})) as {
			ok?: boolean;
			agents?: Array<{ id: string }>;
		};

		expect(mockPost).toHaveBeenCalledTimes(1);
		expect(mockPost).toHaveBeenCalledWith(
			'/ide/settings-actions/rpc',
			expect.objectContaining({
				action: 'settings:listBotAgents',
				payload: {},
			}),
		);
		expect(result.ok).toBe(true);
		expect(result.agents?.map((item) => item.id)).toEqual(['agent-1']);
	});

	it('平台环境：宿主服务不可达时降级为 ide-settings-actions-service-unreachable', async () => {
		installPlatformElectron();
		mockPost.mockRejectedValue(new Error('network down'));

		const shell = createYunaShellMock();
		const result = (await shell.invoke('settings:listBotAgents', {})) as {
			ok?: boolean;
			error?: string;
		};

		expect(result).toEqual({ ok: false, error: 'ide-settings-actions-service-unreachable' });
	});

	it('浏览器 mock 环境：降级为 null（调用方按服务不可用处理），不发起请求', async () => {
		const shell = createYunaShellMock();
		const result = await shell.invoke('settings:listBotAgents', {});

		expect(mockPost).not.toHaveBeenCalled();
		expect(result).toBeNull();
	});
});
