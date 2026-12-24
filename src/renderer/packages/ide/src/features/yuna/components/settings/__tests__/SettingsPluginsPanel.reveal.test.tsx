/**
 * SettingsPluginsPanel 定位目录用例：
 * 覆盖防重复点击 loading、用户/项目根定位参数、失败显式提示、插件目录定位参数。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsPluginsPanel } from '../../../../../../../agent-chat/src/components/settings/SettingsPluginsPanel';

/** 构造面板状态载荷（未安装插件，仅两个根目录） */
function buildPluginState() {
	return {
		ok: true,
		userPluginsRoot: '/tmp/yuna-user-plugins',
		defaultUserPluginsRoot: '/tmp/yuna-user-plugins',
		userPluginsRootCustomized: false,
		projectPluginsRoot: '/tmp/yuna-project/.yuna/plugins',
		installed: [],
		marketplaces: [],
		caseConflicts: [],
	};
}

/** 构造可观测 shell 替身（按 channel 返回状态或定位结果） */
function createShell(invokeImpl: (channel: string, ...args: unknown[]) => Promise<unknown>) {
	const invoke = jest.fn((channel: string, ...args: unknown[]) => {
		if (channel === 'plugins:getState') {
			return Promise.resolve(buildPluginState());
		}
		if (channel === 'plugins:getRuntimeState') {
			return Promise.resolve({ ok: true, plugins: [], contributionConflicts: [] });
		}
		return invokeImpl(channel, ...args);
	});
	return { invoke };
}

/** 渲染插件面板 */
function renderPanel(shell: { invoke: jest.Mock }) {
	return render(
		<I18nProvider>
			<SettingsPluginsPanel shell={shell as unknown as NonNullable<Window['yunaShell']>} />
		</I18nProvider>,
	);
}

describe('SettingsPluginsPanel 定位目录', () => {
	it('点击用户根定位按钮调用定位通道并在请求期间禁用防重复点击', async () => {
		let resolveReveal: (value: unknown) => void = () => undefined;
		const shell = createShell(
			(channel) => {
				if (channel === 'shell:revealAbsolutePath') {
					return new Promise((resolve) => {
						resolveReveal = resolve;
					});
				}
				return Promise.resolve({ ok: true });
			},
		);
		renderPanel(shell);

		expect(await screen.findByText('/tmp/yuna-user-plugins')).toBeInTheDocument();
		const buttons = screen.getAllByRole('button', { name: '定位目录' });
		fireEvent.click(buttons[0]);

		await waitFor(() => {
			expect(shell.invoke).toHaveBeenCalledWith('shell:revealAbsolutePath', '/tmp/yuna-user-plugins');
		});
		expect(buttons[0]).toBeDisabled();
		expect(buttons[0]).toHaveAttribute('aria-busy', 'true');

		resolveReveal({ ok: true });
		await waitFor(() => {
			expect(buttons[0]).toBeEnabled();
		});
	});

	it('项目根定位失败时显示明确错误提示', async () => {
		const shell = createShell((channel) => {
			if (channel === 'shell:revealAbsolutePath') {
				return Promise.resolve({ ok: false, error: 'path-not-found' });
			}
			return Promise.resolve({ ok: true });
		});
		renderPanel(shell);

		expect((await screen.findAllByText('/tmp/yuna-project/.yuna/plugins')).length).toBeGreaterThan(0);
		const buttons = screen.getAllByRole('button', { name: '定位目录' });
		fireEvent.click(buttons[1]);

		expect(await screen.findByRole('alert')).toHaveTextContent(
			'目标路径不存在，请确认目录是否已创建',
		);
		expect(shell.invoke).toHaveBeenCalledWith(
			'shell:revealAbsolutePath',
			'/tmp/yuna-project/.yuna/plugins',
		);
	});

	it('调用抛异常时显式提示不静默吞掉', async () => {
		const shell = createShell((channel) => {
			if (channel === 'shell:revealAbsolutePath') {
				return Promise.reject(new Error('ipc failed'));
			}
			return Promise.resolve({ ok: true });
		});
		renderPanel(shell);

		expect(await screen.findByText('/tmp/yuna-user-plugins')).toBeInTheDocument();
		const buttons = screen.getAllByRole('button', { name: '定位目录' });
		fireEvent.click(buttons[0]);

		expect(await screen.findByRole('alert')).toHaveTextContent('无法定位目标位置: ipc failed');
	});

	it('同步连点启用/停用按钮只发出一次 plugins:setEnabled', async () => {
		let resolveToggle: (value: unknown) => void = () => undefined;
		const state = buildPluginState();
		const plugin = {
			id: 'user:/tmp/yuna-user-plugins/demo',
			pluginName: 'demo',
			displayName: 'demo',
			version: '1.0.0',
			description: 'demo',
			enabled: true,
			scope: 'user',
			sourceKind: 'local',
			installDir: '/tmp/yuna-user-plugins/demo',
		};
		const shell = {
			invoke: jest.fn((channel: string) => {
				if (channel === 'plugins:getState') {
					return Promise.resolve({ ...state, installed: [plugin] });
				}
				if (channel === 'plugins:getRuntimeState') {
					return Promise.resolve({ ok: true, plugins: [], contributionConflicts: [] });
				}
				if (channel === 'plugins:setEnabled') {
					return new Promise((resolve) => {
						resolveToggle = resolve;
					});
				}
				return Promise.resolve({ ok: true });
			}),
		};
		renderPanel(shell);
		const button = await screen.findByRole('button', { name: '停用' });
		fireEvent.click(button);
		fireEvent.click(button);
		expect(shell.invoke.mock.calls.filter((call: unknown[]) => call[0] === 'plugins:setEnabled')).toHaveLength(1);
		expect(button).toBeDisabled();
		resolveToggle({ ok: true });
		await waitFor(() => {
			expect(button).toBeEnabled();
		});
	});

	it('组合激活失败时展示激活失败徽标与错误原因', async () => {
		const state = buildPluginState();
		const plugin = {
			id: 'user:/tmp/yuna-user-plugins/demo',
			pluginName: 'demo',
			displayName: 'demo',
			version: '1.0.0',
			description: 'demo',
			enabled: true,
			scope: 'user',
			sourceKind: 'local',
			installDir: '/tmp/yuna-user-plugins/demo',
			activationError: 'plugin-patch-unavailable',
		};
		const shell = {
			invoke: jest.fn((channel: string) => {
				if (channel === 'plugins:getState') {
					return Promise.resolve({ ...state, installed: [plugin] });
				}
				if (channel === 'plugins:getRuntimeState') {
					return Promise.resolve({ ok: true, plugins: [], contributionConflicts: [] });
				}
				if (channel === 'plugins:doctor') {
					return Promise.resolve({
						ok: true,
						report: {
							checks: [
								{ id: 'manifest', severity: 'ok' },
								{ id: 'services', severity: 'ok' },
								{ id: 'preflight', severity: 'ok' },
								{ id: 'activation', severity: 'error' },
							],
						},
					});
				}
				return Promise.resolve({ ok: true });
			}),
		};
		renderPanel(shell);
		expect(await screen.findByText('激活失败')).toBeInTheDocument();
		expect(screen.getByRole('alert')).toHaveTextContent('plugin-patch-unavailable');
		expect(screen.queryByText('已启用')).not.toBeInTheDocument();
		expect(screen.queryByText('完全支持')).not.toBeInTheDocument();
	});
});
