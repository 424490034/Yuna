/**
 * SettingsCapabilityPanel.test — 通用面板能力分组契约测试
 *
 * 覆盖：浏览器引擎两档分段控件 / 电脑操作开关 / 变更回调载荷
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../i18n';
import { SettingsCapabilityPanel } from '../SettingsCapabilityPanel';
import type { CapabilitySettings } from '../../../../../../../../../shared/ide/capabilitySettings';

/** 默认能力设置 */
const DEFAULT_VALUE: CapabilitySettings = { browserEngine: 'builtin', computerEnabled: false };

/** 渲染面板（包 i18n Provider） */
function renderPanel(
	value: CapabilitySettings = DEFAULT_VALUE,
	onChange: (next: CapabilitySettings) => void = () => undefined,
) {
	return render(
		<I18nProvider>
			<SettingsCapabilityPanel value={value} onChange={onChange} />
		</I18nProvider>,
	);
}

describe('SettingsCapabilityPanel', () => {
	it('渲染浏览器引擎两档选择', () => {
		renderPanel();
		expect(screen.getByRole('radiogroup', { name: /浏览器引擎/ })).toBeInTheDocument();
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toBeInTheDocument();
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toBeInTheDocument();
	});

	it('渲染电脑操作开关', () => {
		renderPanel();
		expect(screen.getByRole('switch', { name: /电脑操作/ })).toBeInTheDocument();
	});

	it('切换引擎时回调新模式', () => {
		const onChange = jest.fn();
		renderPanel(DEFAULT_VALUE, onChange);
		fireEvent.click(screen.getByRole('radio', { name: /外置浏览器/ }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ browserEngine: 'external' }),
		);
	});

	it('切换电脑操作开关时回调新状态', () => {
		const onChange = jest.fn();
		renderPanel(DEFAULT_VALUE, onChange);
		fireEvent.click(screen.getByRole('switch', { name: /电脑操作/ }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ computerEnabled: true }),
		);
	});

	it('当前引擎档位标记为选中', () => {
		renderPanel({ browserEngine: 'external', computerEnabled: true });
		expect(screen.getByRole('radio', { name: /外置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
		expect(screen.getByRole('radio', { name: /内置浏览器/ })).toHaveAttribute(
			'aria-checked',
			'false',
		);
		expect(screen.getByRole('switch', { name: /电脑操作/ })).toHaveAttribute(
			'aria-checked',
			'true',
		);
	});
});
