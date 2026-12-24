/**
 * MCP 设置面板工具开关持久化测试：IDE 专属 server 落设置域，宿主继承 server 走更新路由。
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsMcpPanel, type SettingsMcpPanelProps } from '../../../../../../../agent-chat/src/components/settings/SettingsMcpPanel';
import type { McpServerConfig, McpServerStatus, McpToolDef } from '../../../../../../../agent-chat/src/types/mcpTypes';
import { pluginSlotRegistry } from '../../../../../../../agent-chat/src/extensions/pluginSlotsCore';

// info 自主安装卡片与本用例无关，替换为空组件避免其异步加载干扰断言
jest.mock('../../../../../../../agent-chat/src/components/settings/SettingsMcpAutonomyCard', () => ({
	SettingsMcpAutonomyCard: () => null,
}));

/** 构造测试工具定义 */
function makeTool(name: string): McpToolDef {
	return {
		name,
		description: '示例工具',
		inputSchema: { type: 'object', properties: {}, required: [] },
	};
}

/** 构造 IDE 专属 server 配置 */
function makeIdeServer(): McpServerConfig {
	return {
		id: 'ide.test',
		name: 'IDE Server',
		enabled: true,
		transport: 'stdio',
		command: 'npx',
		args: [],
		env: {},
		autoStart: true,
		timeout: 30000,
		autoApproveTools: [],
		disabledTools: [],
	};
}

/** 构造宿主继承 server 配置 */
function makeHostServer(): McpServerConfig {
	return {
		id: 'host.test',
		name: 'Host Server',
		enabled: true,
		transport: 'stdio',
		command: 'npx',
		args: [],
		env: {},
		autoStart: true,
		source: 'manual',
		autoApproveTools: [],
		disabledTools: [],
	};
}

/** 构造 server 运行时状态 */
function makeStatus(id: string): McpServerStatus {
	return {
		id,
		status: 'connected',
		tools: [makeTool('read_file')],
		resources: [],
		prompts: [],
	};
}

/** 创建 shell 调用替身 */
function makeShell() {
	const invoke = jest.fn(async (channel: string, _payload?: unknown) => {
		if (channel === 'mcp:getBuiltinSettings') {
			return { ok: true, settings: { enabled: false, whitelist: { packages: [], urls: [], commands: [] } } };
		}
		if (channel === 'plugins:getRuntimeState') {
			return { mcpServers: [] };
		}
		return { ok: true };
	});
	const shell = {
		invoke,
		subscribePluginsChanged: () => () => undefined,
	} as unknown as NonNullable<Window['yunaShell']>;
	return { shell, invoke };
}

/** 渲染 MCP 设置面板 */
function renderPanel(overrides: Partial<SettingsMcpPanelProps>) {
	const onChangeServers = jest.fn();
	const onRefreshInheritedServers = jest.fn().mockResolvedValue(undefined);
	const { shell, invoke } = makeShell();
	const props: SettingsMcpPanelProps = {
		servers: [],
		statuses: [],
		onChangeServers,
		onRefreshStatuses: jest.fn().mockResolvedValue(undefined),
		onStartServer: jest.fn(),
		onStopServer: jest.fn(),
		onRestartServer: jest.fn(),
		shell,
		inheritedServers: [],
		inheritedStatuses: [],
		inheritedOverrides: {},
		onToggleInheritedServer: jest.fn(),
		onRefreshInheritedStatuses: jest.fn().mockResolvedValue(undefined),
		onRefreshInheritedServers,
		...overrides,
	};
	const utils = render(
		<I18nProvider>
			<SettingsMcpPanel {...props} />
		</I18nProvider>,
	);
	return { ...utils, invoke, onChangeServers, onRefreshInheritedServers };
}

describe('SettingsMcpPanel 工具开关持久化', () => {
	it('IDE 专属 server 切换自动批准后写入 IDE 设置域', async () => {
		const ideServer = makeIdeServer();
		const { onChangeServers } = renderPanel({
			servers: [ideServer],
			statuses: [makeStatus(ideServer.id)],
		});

		fireEvent.click(screen.getByRole('button', { name: '1 个工具' }));
		fireEvent.click(screen.getByLabelText('read_file 自动批准'));

		expect(onChangeServers).toHaveBeenCalledTimes(1);
		const nextServers = onChangeServers.mock.calls[0][0] as McpServerConfig[];
		expect(nextServers[0].autoApproveTools).toEqual(['read_file']);
		// 刷新面板挂载期的异步插件列表，避免状态更新落在测试作用域外
		await act(async () => {
			await Promise.resolve();
		});
	});

	it('宿主继承 server 切换自动批准后复用更新路由保存', async () => {
		const hostServer = makeHostServer();
		const { invoke, onRefreshInheritedServers } = renderPanel({
			inheritedServers: [hostServer],
			inheritedStatuses: [makeStatus(hostServer.id)],
		});

		fireEvent.click(screen.getByRole('button', { name: '1 个工具' }));
		fireEvent.click(screen.getByLabelText('read_file 自动批准'));

		await waitFor(() => {
			expect(invoke.mock.calls.some((call) => call[0] === 'mcp:saveServer')).toBe(true);
		});
		const saveCall = invoke.mock.calls.find((call) => call[0] === 'mcp:saveServer');
		const payload = saveCall?.[1] as McpServerConfig;
		expect(payload.autoApproveTools).toEqual(['read_file']);
		expect(onRefreshInheritedServers).toHaveBeenCalled();
	});
});

describe('SettingsMcpPanel 未信任 server 信任入口', () => {
	it('未信任 stdio server 渲染信任按钮并调用宿主信任通道', async () => {
		const untrusted: McpServerConfig = {
			...makeHostServer(),
			transport: 'stdio',
			isTrusted: false,
		};
		const { invoke, onRefreshInheritedServers } = renderPanel({
			inheritedServers: [untrusted],
			inheritedStatuses: [],
		});

		fireEvent.click(screen.getByRole('button', { name: /信任并连接|Trust and connect/ }));

		await waitFor(() => {
			expect(invoke.mock.calls.some((call) => call[0] === 'mcp:trustServer')).toBe(true);
		});
		const trustCall = invoke.mock.calls.find((call) => call[0] === 'mcp:trustServer');
		expect(trustCall?.[1]).toBe(untrusted.id);
		await waitFor(() => expect(onRefreshInheritedServers).toHaveBeenCalled());
	});

	it('已信任 server 不渲染信任按钮', () => {
		const trusted: McpServerConfig = { ...makeHostServer(), isTrusted: true };
		renderPanel({ inheritedServers: [trusted] });
		expect(screen.queryByRole('button', { name: /信任并连接|Trust and connect/ })).toBeNull();
	});
});
describe('SettingsMcpPanel connectors 槽位', () => {
  it('connectors.actions/custom 复用现有 MCP 新建抽屉并提供 view/setView', async () => {
    const disposeAction = pluginSlotRegistry.register({
      slotId: 'connectors.actions',
      pluginId: 'test:connectors',
      renderer: (ctx) => (
        <button
          type="button"
          onClick={() => (ctx as unknown as { setView: (view: unknown) => void }).setView({ kind: 'new' })}
        >
          插件新增连接器
        </button>
      ),
    });
    const disposeCustom = pluginSlotRegistry.register({
      slotId: 'connectors.custom',
      pluginId: 'test:connectors',
      renderer: (ctx) => (
        <div data-testid="connector-custom-view">
          {(ctx as unknown as { view?: { kind?: string } }).view?.kind ?? 'none'}
        </div>
      ),
    });
    try {
      renderPanel({});
      await act(async () => { await Promise.resolve(); });
      expect(screen.getByTestId('connector-custom-view')).toHaveTextContent('list');
      fireEvent.click(screen.getByRole('button', { name: '插件新增连接器' }));
      expect(screen.getByTestId('connector-custom-view')).toHaveTextContent('new');
    } finally {
      act(() => {
        disposeAction();
        disposeCustom();
      });
    }
  });
});