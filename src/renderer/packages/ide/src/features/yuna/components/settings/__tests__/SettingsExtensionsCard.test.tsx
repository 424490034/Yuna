/**
 * @jest-environment jsdom
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsExtensionsCard } from '../../../../../../../agent-chat/src/components/settings/SettingsExtensionsCard';
import type { ExtHostSettings } from '../../../../../../../agent-chat/src/extensions/extensionsClient';

if (typeof globalThis.MessageChannel === 'undefined') {
	globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

const mockGetHostSettings = jest.fn<Promise<ExtHostSettings>, []>();
const mockSetHostSettings = jest.fn<Promise<ExtHostSettings>, [Partial<ExtHostSettings>]>();

jest.mock('../../../../../../../agent-chat/src/extensions/extensionsClient', () => ({
	getHostSettings: () => mockGetHostSettings(),
	setHostSettings: (patch: Partial<ExtHostSettings>) => mockSetHostSettings(patch),
}));

jest.mock('../../../../../../../agent-chat/src/components/settings/SettingsExtensionsSyncSection', () => ({
	SettingsExtensionsSyncSection: () => null,
}));

const BASE: ExtHostSettings = {
	enabled: true,
	activateOnStartup: false,
	proposedApi: 'off',
	marketplaceUrl: 'https://open-vsx.org',
};

/** 渲染扩展设置卡 */
function renderCard() {
	return render(
		<I18nProvider>
			<SettingsExtensionsCard />
		</I18nProvider>
	);
}

describe('SettingsExtensionsCard 开关即时反馈与重载提示', () => {
	beforeEach(() => {
		mockGetHostSettings.mockReset().mockResolvedValue({ ...BASE });
		mockSetHostSettings.mockReset();
	});

	it('保存请求未返回时控件先显示目标状态，不在保存中弹回旧值', async () => {
		let resolveSave: ((value: ExtHostSettings) => void) | null = null;
		mockSetHostSettings.mockReturnValue(
			new Promise<ExtHostSettings>((resolve) => {
				resolveSave = resolve;
			})
		);
		renderCard();
		await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(3));
		const enable = screen.getAllByRole('checkbox')[0];
		fireEvent.click(enable);

		expect(enable).not.toBeChecked();
		expect(mockSetHostSettings).toHaveBeenCalledWith({ enabled: false });

		await act(async () => {
			resolveSave?.({ ...BASE, enabled: false });
		});
		await waitFor(() => expect(enable).not.toBeChecked());
	});

	it('切换 API 提案后持续提示需重载窗口，不把保存成功误报为当前已生效', async () => {
		mockSetHostSettings.mockImplementation(async (patch) => ({ ...BASE, ...patch }));
		renderCard();
		await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(3));
		const switches = screen.getAllByRole('checkbox');
		fireEvent.click(switches[2]);

		expect(switches[2]).toBeChecked();
		await waitFor(() => expect(screen.getByTestId('extensions-reload-notice')).toBeInTheDocument());
		expect(screen.getByRole('button', { name: '重新加载窗口' })).toBeInTheDocument();
	});

	it('收到其他窗口的主进程广播后更新开关显示', async () => {
		let listener: ((payload: unknown) => void) | null = null;
		const previousShell = window.yunaShell;
		window.yunaShell = {
			subscribeExtensionsSettingsChanged: (callback: (payload: unknown) => void) => {
				listener = callback;
				return () => undefined;
			},
		} as unknown as Window['yunaShell'];
		renderCard();
		await waitFor(() => expect(screen.getAllByRole('checkbox')).toHaveLength(3));
		const enable = screen.getAllByRole('checkbox')[0];
		expect(enable).toBeChecked();
		await act(async () => {
			listener?.({
				scope: 'host',
				settings: { ...BASE, enabled: false, activateOnStartup: true },
			});
		});
		expect(enable).not.toBeChecked();
		window.yunaShell = previousShell;
	});
});
