/**
 * 自动更新设置面板测试：版本信息、状态区分、手动下载、保存开关与失败回滚。
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { AutoUpdateStatus } from '../../../../../../../agent-chat/src/types/ipcTypes';
import { SettingsAutoUpdatePanel } from '../../../../../../../agent-chat/src/components/settings/SettingsAutoUpdatePanel';

/** 本面板所需的 shell 替身接口 */
type Shell = NonNullable<Window['yunaShell']>;

/** 构造本面板所需的 shell 替身 */
function makeShell(
	initialStatus: AutoUpdateStatus = { state: 'idle' },
	options: {
		checkResult?: AutoUpdateStatus;
		settingsSetResult?: { ok: boolean; error?: string };
	} = {},
) {
	/** 状态推送回调 */
	let push: ((status: AutoUpdateStatus) => void) | null = null;
	/** 通道调用替身 */
	const invoke = jest.fn(async (channel: string) => {
		switch (channel) {
			case 'settings:get':
				return { autoUpdate: { enabled: true, allowDifferential: true } };
			case 'app:getVersion':
				return { version: '0.0.6' };
			case 'auto-update:get-status':
				return initialStatus;
			case 'auto-update:check':
				return { ok: true, ...(options.checkResult ?? { state: 'not-available' }) };
			case 'auto-update:download':
				return { ok: true };
			case 'auto-update:install':
				return { ok: true };
			case 'settings:set':
				return options.settingsSetResult ?? { ok: true };
			default:
				return { ok: true };
		}
	});
	/** 面板消费的 shell 替身 */
	const shell = {
		invoke,
		subscribeAutoUpdateStatus: jest.fn((cb: (status: AutoUpdateStatus) => void) => {
			push = cb;
			return () => {
				push = null;
			};
		}),
	} as unknown as Shell;
	return { shell, invoke, pushStatus: (status: AutoUpdateStatus) => push?.(status) };
}

/** 渲染自动更新面板 */
function renderPanel(shell: Shell) {
	return render(
		<I18nProvider>
			<SettingsAutoUpdatePanel shell={shell} />
		</I18nProvider>,
	);
}

describe('SettingsAutoUpdatePanel', () => {
	it('展示当前版本并区分「不支持」与「已是最新版本」，且检查按钮可重试', async () => {
		const unsupported = makeShell({ state: 'not-available', reason: 'unsupported' });
		const view = renderPanel(unsupported.shell);
		expect(await screen.findByText('Yuna v0.0.6')).toBeInTheDocument();
		expect(await screen.findByText('当前环境不支持自动更新（开发模式）')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '检查更新' })).toBeEnabled();
		view.unmount();

		const latest = makeShell({ state: 'not-available' });
		renderPanel(latest.shell);
		expect(await screen.findByText('当前已是最新版本')).toBeInTheDocument();
		expect(screen.queryByText('当前环境不支持自动更新（开发模式）')).not.toBeInTheDocument();
	});

	it('检查到新版本后展示更新详情并可手动下载', async () => {
		const { shell, invoke } = makeShell(
			{ state: 'idle' },
			{ checkResult: { state: 'available', info: { version: '0.1.0' } } },
		);
		renderPanel(shell);
		await screen.findByText('Yuna v0.0.6');

		fireEvent.click(screen.getByRole('button', { name: '检查更新' }));

		expect(await screen.findByRole('button', { name: '立即下载' })).toBeInTheDocument();
		expect(screen.getAllByText('发现新版本 v0.1.0')).toHaveLength(1);
		expect(invoke).toHaveBeenCalledWith('auto-update:check');

		fireEvent.click(screen.getByRole('button', { name: '立即下载' }));
		await waitFor(() =>
			expect(invoke).toHaveBeenCalledWith('auto-update:download'),
		);
	});

	it('更新服务不可达时展示本地化错误并允许重新检查', async () => {
		const { shell, invoke } = makeShell();
		invoke.mockImplementation(async (channel: string) => {
			if (channel === 'settings:get') {
				return { autoUpdate: { enabled: true, allowDifferential: true } };
			}
			if (channel === 'app:getVersion') return { version: '0.0.6' };
			if (channel === 'auto-update:get-status' || channel === 'auto-update:check') {
				return { ok: false, error: 'update-service-unreachable' };
			}
			return { ok: true };
		});
		renderPanel(shell);

		expect(await screen.findByText('无法连接更新服务，请稍后重试')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: '检查更新' }));

		await waitFor(() => expect(invoke).toHaveBeenCalledWith('auto-update:check'));
		expect(screen.getByText('无法连接更新服务，请稍后重试')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '检查更新' })).toBeEnabled();
	});

	it('自动检查开关关闭时仍可手动检查更新', async () => {
		const { shell, invoke } = makeShell({ state: 'idle' });
		invoke.mockImplementation(async (channel: string) => {
			if (channel === 'settings:get') {
				return { autoUpdate: { enabled: false, allowDifferential: true } };
			}
			if (channel === 'app:getVersion') return { version: '0.0.6' };
			if (channel === 'auto-update:get-status') return { state: 'idle' };
			if (channel === 'auto-update:check') return { ok: true, state: 'not-available' };
			return { ok: true };
		});
		renderPanel(shell);
		const toggle = await screen.findByRole('switch', { name: '启用自动更新' });
		await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
		expect(screen.getByRole('switch', { name: '允许差异化更新' })).toBeDisabled();

		const checkButton = screen.getByRole('button', { name: '检查更新' });
		expect(checkButton).toBeEnabled();
		fireEvent.click(checkButton);
		await waitFor(() => expect(invoke).toHaveBeenCalledWith('auto-update:check'));
	});

	it('切换自动更新开关只写入 autoUpdate 域，保存中禁用重复点击', async () => {
		/** 挂起的设置写入结果（闭包内赋值，声明处不给初值以避免类型收窄为 null） */
		let resolveSave: ((value: { ok: boolean }) => void) | undefined;
		const { shell, invoke } = makeShell();
		const pendingSave = new Promise<{ ok: boolean }>((resolve) => {
			resolveSave = resolve;
		});
		invoke.mockImplementation(async (channel: string) => {
			if (channel === 'settings:set') return pendingSave;
			if (channel === 'settings:get') return { autoUpdate: { enabled: true, allowDifferential: true } };
			if (channel === 'app:getVersion') return { version: '0.0.6' };
			if (channel === 'auto-update:get-status') return { state: 'idle' };
			return { ok: true };
		});
		renderPanel(shell);
		const toggle = await screen.findByRole('switch', { name: '启用自动更新' });

		fireEvent.click(toggle);
		await waitFor(() =>
			expect(invoke).toHaveBeenCalledWith('settings:set', { autoUpdate: { enabled: false } }),
		);
		expect(toggle).toBeDisabled();
		expect(toggle).toHaveAttribute('aria-checked', 'false');
		expect(screen.getByRole('switch', { name: '允许差异化更新' })).toBeDisabled();

		resolveSave?.({ ok: true });
		await waitFor(() => expect(toggle).toBeEnabled());
		expect(toggle).toHaveAttribute('aria-checked', 'false');
	});

	it('保存失败时回滚开关并展示错误提示', async () => {
		const { shell } = makeShell(
			{ state: 'idle' },
			{ settingsSetResult: { ok: false, error: 'save failed' } },
		);
		renderPanel(shell);
		const toggle = await screen.findByRole('switch', { name: '启用自动更新' });

		fireEvent.click(toggle);

		expect(await screen.findByRole('alert')).toHaveTextContent('保存更新设置失败，请重试。');
		expect(toggle).toHaveAttribute('aria-checked', 'true');
		expect(toggle).toBeEnabled();
	});

	it('状态推送切换到下载中时展示进度并隐藏可用版本卡片', async () => {
		const { shell, pushStatus } = makeShell(
			{ state: 'available', info: { version: '0.1.0' } },
		);
		renderPanel(shell);
		expect(await screen.findByRole('button', { name: '立即下载' })).toBeInTheDocument();

		act(() => {
			pushStatus({
				state: 'downloading',
				progress: { percent: 50, bytesPerSecond: 2048, total: 4096, transferred: 2048 },
			});
		});

		expect(await screen.findByText(/50\.0%/)).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: '立即下载' })).not.toBeInTheDocument();
	});
});
