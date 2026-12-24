/**
 * SettingsBrowserPanel.test — 浏览器设置面板契约：统一卡片/字段风格与开关交互。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsBrowserPanel } from '../../../../../../../agent-chat/src/components/settings/SettingsBrowserPanel';

/** 渲染面板（无 shell 时走默认配置，不触发 IPC） */
function renderPanel() {
	return render(
		<I18nProvider>
			<SettingsBrowserPanel shell={null} />
		</I18nProvider>,
	);
}

describe('SettingsBrowserPanel（浏览器设置主题风格）', () => {
	it('面板使用共享设置卡片与字段类，不再裸用旧浏览器控件类', async () => {
		const { container } = renderPanel();
		await waitFor(() => {
			expect(container.querySelectorAll('.ref-settings-agent-card').length).toBeGreaterThanOrEqual(4);
		});
		expect(container.querySelector('.ref-browser-settings-toggle')).toBeNull();
		expect(container.querySelector('.ref-browser-settings-input')).toBeNull();
		expect(container.querySelector('.ref-browser-settings-segment')).toBeNull();
		expect(container.querySelector('.ref-settings-search-textarea')).not.toBeNull();
	});

	it('拦截追踪开关可点击切换并同步 aria-checked', async () => {
		renderPanel();
		const toggle = await screen.findByRole('switch');
		const before = toggle.getAttribute('aria-checked');

		fireEvent.click(toggle);

		expect(toggle.getAttribute('aria-checked')).not.toBe(before);
	});

	it('代理模式使用三档分段并保持单选语义', async () => {
		const { container } = renderPanel();
		await waitFor(() => {
			expect(container.querySelector('.ref-settings-segmented--3')).not.toBeNull();
		});
		expect(screen.getAllByRole('radio').length).toBeGreaterThanOrEqual(3);
	});
});
