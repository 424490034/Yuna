// info 面板 + 菜单 MCP 数据源契约：真实 mcp:* 通道拉取、实时状态合并、启停与重试
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { useMcpStatusEvents } from '../../../../../../../agent-chat/src/hooks/useMcpStatusEvents';
import type { McpLiveServerStatus } from '../../../../../../../agent-chat/src/hooks/useMcpStatusEvents';
import type { McpServerConfig, McpServerStatus } from '../../../../../../../agent-chat/src/types/mcpTypes';
import { useComposerMcpMenu } from '../../../../../../../agent-chat/src/components/panel/useComposerMcpMenu';

// info 平台壳由测试注入（无壳场景置 undefined）
let mockShell: NonNullable<Window['yunaShell']> | undefined;

jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellChromeCore: () => ({
		shell: mockShell,
		t: (key: string) => key,
		setLocale: () => undefined,
		locale: 'zh-CN',
	}),
}));

jest.mock('../../../../../../../agent-chat/src/hooks/useMcpStatusEvents', () => ({
	useMcpStatusEvents: jest.fn(),
}));

jest.mock('antd', () => ({ message: { error: jest.fn() } }));

// info antd 消息提示（失败回滚断言用）
import { message } from 'antd';

const mockedUseMcpStatusEvents = useMcpStatusEvents as jest.MockedFunction<
	typeof useMcpStatusEvents
>;
const mockMessageError = message.error as jest.Mock;

// info 测试用 MCP server 配置（含完整字段，校验 saveServer 透传）
const SERVER: McpServerConfig = {
	id: 'srv-1',
	name: 'Docs',
	enabled: true,
	transport: 'stdio',
	command: 'npx',
	args: ['-y', 'docs-mcp'],
	env: { TOKEN: 'test' },
	autoStart: true,
	timeout: 30000,
};

// info 测试用 MCP 状态快照
const STATUS: McpServerStatus = {
	id: 'srv-1',
	status: 'connected',
	tools: [{ name: 'a', inputSchema: { type: 'object' } }, { name: 'b', inputSchema: { type: 'object' } }],
	resources: [],
	prompts: [],
};

// info 可变的宿主配置/状态与失败开关（模拟真实通道回包）
let hostServers: McpServerConfig[] = [];
let hostStatuses: McpServerStatus[] = [];
let saveFails = false;
let getServersFails = false;

// info 构造各通道回包的平台壳
function buildShell() {
	return {
		invoke: jest.fn(async (channel: string, payload?: unknown) => {
			if (channel === 'mcp:getServers') {
				if (getServersFails) {
					throw new Error('get-servers-failed');
				}
				return { ok: true, servers: hostServers.map((server) => ({ ...server })) };
			}
			if (channel === 'mcp:getStatuses') {
				return { ok: true, statuses: hostStatuses.map((status) => ({ ...status })) };
			}
			if (channel === 'mcp:saveServer') {
				if (saveFails) {
					return { ok: false, error: 'save-failed' };
				}
				const next = payload as McpServerConfig;
				hostServers = hostServers.map((server) =>
					server.id === next.id ? { ...server, enabled: next.enabled } : server
				);
				return { ok: true };
			}
			return undefined;
		}),
	} as unknown as NonNullable<Window['yunaShell']>;
}

// info 渲染 hook 并带 i18n 上下文
function renderMcpMenu(plusMenuOpen: boolean) {
	const wrapper = ({ children }: { children: ReactNode }) => <I18nProvider>{children}</I18nProvider>;
	return renderHook(({ open }: { open: boolean }) => useComposerMcpMenu(open), {
		initialProps: { open: plusMenuOpen },
		wrapper,
	});
}

beforeEach(() => {
	hostServers = [{ ...SERVER }];
	hostStatuses = [{ ...STATUS }];
	saveFails = false;
	getServersFails = false;
	mockShell = buildShell();
	mockMessageError.mockClear();
	mockedUseMcpStatusEvents.mockReturnValue({
		statuses: {},
		connected: true,
		reconnect: () => undefined,
		retryServer: jest.fn(async () => undefined),
	});
});

describe('useComposerMcpMenu', () => {
	// info 菜单关闭时不发起任何请求
	it('菜单关闭时不拉取 MCP 数据', () => {
		const { result } = renderMcpMenu(false);
		expect(mockShell?.invoke).not.toHaveBeenCalled();
		expect(result.current.servers).toEqual([]);
	});

	// info 菜单打开时各拉一次 servers/statuses，并合并为菜单项
	it('打开菜单拉取一次列表与状态', async () => {
		const { result } = renderMcpMenu(true);
		await waitFor(() => expect(result.current.servers).toHaveLength(1));
		expect(mockShell?.invoke).toHaveBeenCalledWith('mcp:getServers');
		expect(mockShell?.invoke).toHaveBeenCalledWith('mcp:getStatuses');
		expect(result.current.servers[0]).toMatchObject({
			id: 'srv-1',
			name: 'Docs',
			enabled: true,
			transport: 'stdio',
			status: 'connected',
			toolsCount: 2,
		});
	});

	// info 重复渲染同一展开态不重复请求
	it('同一展开态重渲染不重复拉取', async () => {
		const { result, rerender } = renderMcpMenu(true);
		await waitFor(() => expect(result.current.servers).toHaveLength(1));
		const calls = (mockShell?.invoke as jest.Mock).mock.calls.length;
		rerender({ open: true });
		await act(async () => undefined);
		expect((mockShell?.invoke as jest.Mock).mock.calls.length).toBe(calls);
	});

	// info SSE 实时状态优先于一次性快照
	it('实时状态覆盖快照的 status/error/toolCount', async () => {
		const live: McpLiveServerStatus = { status: 'error', toolCount: 5, error: 'boom' };
		mockedUseMcpStatusEvents.mockReturnValue({
			statuses: { 'srv-1': live },
			connected: true,
			reconnect: () => undefined,
			retryServer: jest.fn(async () => undefined),
		});
		const { result } = renderMcpMenu(true);
		await waitFor(() => expect(result.current.servers).toHaveLength(1));
		expect(result.current.servers[0]).toMatchObject({
			status: 'error',
			error: 'boom',
			toolsCount: 5,
		});
	});

	// info 启停：乐观更新 + 全量配置写回 + 成功后重新拉取
	it('切换启用状态写入完整配置并刷新', async () => {
		const { result } = renderMcpMenu(true);
		await waitFor(() => expect(result.current.servers).toHaveLength(1));

		await act(async () => {
			await result.current.toggle('srv-1', false);
		});

		expect(mockShell?.invoke).toHaveBeenCalledWith(
			'mcp:saveServer',
			expect.objectContaining({
				id: 'srv-1',
				name: 'Docs',
				transport: 'stdio',
				command: 'npx',
				args: ['-y', 'docs-mcp'],
				enabled: false,
			})
		);
		expect(result.current.servers[0].enabled).toBe(false);
		const getServersCalls = (mockShell?.invoke as jest.Mock).mock.calls.filter(
			([channel]) => channel === 'mcp:getServers'
		);
		expect(getServersCalls.length).toBe(2);
	});

	// info 启停失败：回滚本地状态并提示
	it('切换失败回滚并提示', async () => {
		saveFails = true;
		const { result } = renderMcpMenu(true);
		await waitFor(() => expect(result.current.servers).toHaveLength(1));

		await act(async () => {
			await result.current.toggle('srv-1', false);
		});

		expect(result.current.servers[0].enabled).toBe(true);
		expect(mockMessageError).toHaveBeenCalled();
	});

	// info 重试走 SSE hook 的真实 /mcp/retry 封装
	it('重试调用 retryServer', async () => {
		const retryServer = jest.fn(async () => undefined);
		mockedUseMcpStatusEvents.mockReturnValue({
			statuses: {},
			connected: true,
			reconnect: () => undefined,
			retryServer,
		});
		const { result } = renderMcpMenu(true);
		await waitFor(() => expect(result.current.servers).toHaveLength(1));

		await act(async () => {
			await result.current.retry('srv-1');
		});

		expect(retryServer).toHaveBeenCalledWith('srv-1');
	});

	// info 列表加载期间标记 loading，避免把请求中误报为“未配置”
	it('列表加载期间标记 loading，完成后复位', async () => {
		// info 延迟 servers 回包
		let resolveServers: (value: unknown) => void = () => undefined;
		const serversPromise = new Promise((resolve) => {
			resolveServers = resolve;
		});
		mockShell = {
			invoke: jest.fn(async (channel: string) => {
				if (channel === 'mcp:getServers') {
					return serversPromise;
				}
				if (channel === 'mcp:getStatuses') {
					return { ok: true, statuses: [] };
				}
				return undefined;
			}),
		} as unknown as NonNullable<Window['yunaShell']>;

		const { result } = renderMcpMenu(true);
		expect(result.current.loading).toBe(true);

		await act(async () => {
			resolveServers({ ok: true, servers: [{ ...SERVER }] });
			await serversPromise;
		});

		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.error).toBe(false);
		expect(result.current.servers).toHaveLength(1);
	});

	// info 宿主返回 ok=false 时同样进入失败态
	it('宿主 ok=false 时标记 error', async () => {
		mockShell = {
			invoke: jest.fn(async (channel: string) => {
				if (channel === 'mcp:getServers') {
					return { ok: false, error: 'forbidden' };
				}
				if (channel === 'mcp:getStatuses') {
					return { ok: true, statuses: [] };
				}
				return undefined;
			}),
		} as unknown as NonNullable<Window['yunaShell']>;

		const { result } = renderMcpMenu(true);
		await waitFor(() => expect(result.current.error).toBe(true));
		expect(result.current.servers).toEqual([]);
	});

	// info 加载失败标记 error，并可 reload 重试成功
	it('列表加载失败标记 error，reload 后可恢复', async () => {
		getServersFails = true;
		const { result } = renderMcpMenu(true);

		await waitFor(() => expect(result.current.error).toBe(true));
		expect(result.current.loading).toBe(false);
		expect(result.current.servers).toEqual([]);

		// info 后端恢复后重试
		getServersFails = false;
		await act(async () => {
			result.current.reload();
			await Promise.resolve();
		});

		await waitFor(() => expect(result.current.servers).toHaveLength(1));
		expect(result.current.error).toBe(false);
	});

	// info 无平台壳：列表为空且不崩溃
	it('壳缺失时返回空列表且不报错', async () => {
		mockShell = undefined;
		const { result } = renderMcpMenu(true);
		await act(async () => undefined);
		expect(result.current.servers).toEqual([]);
		await act(async () => {
			await result.current.toggle('srv-1', false);
		});
		expect(result.current.servers).toEqual([]);
	});
});
