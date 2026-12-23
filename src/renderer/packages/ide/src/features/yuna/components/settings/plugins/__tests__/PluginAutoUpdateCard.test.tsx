/**
 * 自动更新卡片用例：初始模式、检查更新、全部升级与加载态
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PluginAutoUpdateCard } from '../../../../../../../../agent-chat/src/components/settings/plugins/PluginAutoUpdateCard';

/** 一条更新行 */
const UPDATE_ROW = {
	marketplaceName: 'demo-market',
	pluginName: 'demo',
	scope: 'user' as const,
	from: '1.0.0',
	to: '2.0.0',
};

/** 构造 shell mock（只覆盖本组件通道） */
function makeShell(): NonNullable<Window['yunaShell']> {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'plugins:getAutoUpdate') {
			return { ok: true, mode: 'notify', status: null };
		}
		if (channel === 'plugins:checkUpdates') {
			return { ok: true, rows: [UPDATE_ROW] };
		}
		if (channel === 'plugins:upgradeAll') {
			return { ok: true, mode: 'notify', updates: [UPDATE_ROW], upgraded: [UPDATE_ROW], failed: [] };
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染自动更新卡片 */
function renderCard(shell: NonNullable<Window['yunaShell']>, onApplied = jest.fn()) {
	return render(
		<I18nProvider>
			<PluginAutoUpdateCard shell={shell} onApplied={onApplied} />
		</I18nProvider>,
	);
}

describe('PluginAutoUpdateCard', () => {
	it('初始加载策略并可在检查后展示更新行', async () => {
		const shell = makeShell();
		renderCard(shell);
		expect(await screen.findByText('市场自动更新')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: '检查更新' }));

		expect(await screen.findByText('发现 1 个可用更新。')).toBeInTheDocument();
		expect(screen.getByText('demo')).toBeInTheDocument();
		expect(screen.getByText('1.0.0 → 2.0.0')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '全部升级' })).toBeEnabled();
	});

	it('全部升级后提示数量并触发刷新回调', async () => {
		const shell = makeShell();
		const onApplied = jest.fn();
		renderCard(shell, onApplied);

		fireEvent.click(await screen.findByRole('button', { name: '检查更新' }));
		await screen.findByText('发现 1 个可用更新。');
		fireEvent.click(screen.getByRole('button', { name: '全部升级' }));

		await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
		expect(await screen.findByText('已升级 1 个插件。')).toBeInTheDocument();
	});

	it('无更新时升级按钮保持禁用', async () => {
		const shell = makeShell();
		renderCard(shell);
		await screen.findByText('市场自动更新');
		expect(screen.getByRole('button', { name: '全部升级' })).toBeDisabled();
	});
});
