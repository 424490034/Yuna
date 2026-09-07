// src/renderer/packages/ide/src/features/yuna/mock/__tests__/yunaShellMcpDelete.test.ts
// info yunaShellMock MCP delete 通道契约测试：平台环境映射宿主 /mcp/remove-server、载荷校验与降级行为
import { createYunaShellMock } from '../yunaShellMock';

/** axiosInstance mock：post 行为由用例定制 */
const mockPost = jest.fn();

// info mock axiosInstance（postNodeServer 依赖，测试中仅验证转发 URL/载荷与降级语义）
jest.mock('../../../../config/setupAxios', () => ({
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

describe('yunaShellMock mcp:deleteServer', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		delete (window as unknown as { electron?: unknown }).electron;
	});

	afterEach(() => {
		delete (window as unknown as { electron?: unknown }).electron;
	});

	it('平台环境：载荷 {id} 映射宿主 /mcp/remove-server 并返回 {ok:true}', async () => {
		installPlatformElectron();
		mockPost.mockResolvedValue({ data: { ok: true } });

		const shell = createYunaShellMock();
		const result = (await shell.invoke('mcp:deleteServer', { id: 'srv-1' })) as { ok?: boolean };

		expect(mockPost).toHaveBeenCalledTimes(1);
		expect(mockPost).toHaveBeenCalledWith('/mcp/remove-server', { body: { serverId: 'srv-1' } });
		expect(result).toEqual({ ok: true });
	});

	it('平台环境：id 为空返回 invalid-server-id 且不发起请求', async () => {
		installPlatformElectron();

		const shell = createYunaShellMock();
		const result = (await shell.invoke('mcp:deleteServer', { id: '' })) as { ok?: boolean; error?: string };

		expect(mockPost).not.toHaveBeenCalled();
		expect(result).toEqual({ ok: false, error: 'invalid-server-id' });
	});

	it('平台环境：宿主服务不可达时降级为 ide-mcp-service-unreachable', async () => {
		installPlatformElectron();
		mockPost.mockRejectedValue(new Error('network down'));

		const shell = createYunaShellMock();
		const result = (await shell.invoke('mcp:deleteServer', { id: 'srv-1' })) as { ok?: boolean; error?: string };

		expect(result).toEqual({ ok: false, error: 'ide-mcp-service-unreachable' });
	});

	it('浏览器 mock 环境：走本地兜底返回 {ok:true} 且不发起请求', async () => {
		const shell = createYunaShellMock();
		const result = (await shell.invoke('mcp:deleteServer', { id: 'srv-1' })) as { ok?: boolean };

		expect(mockPost).not.toHaveBeenCalled();
		expect(result).toEqual({ ok: true });
	});
});
