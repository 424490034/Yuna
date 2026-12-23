/**
 * SettingsPreferencesSection.test — 通用偏好区块「恢复默认」入口契约测试。
 * 覆盖：默认值禁用恢复 / 非默认值可恢复并走既有 onChange 保存链路。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsPreferencesSection } from '../../../../../../../agent-chat/src/components/settings/SettingsPreferencesSection';
import { DEFAULT_STARTUP_WINDOW_PREFERENCE } from '../../../../../../../agent-chat/src/utils/preferencesSettings';

/** 渲染受控偏好区块 */
function renderSection(value: 'system' | 'agent' | 'editor', onChange: jest.Mock) {
	return render(
		<I18nProvider>
			<SettingsPreferencesSection
				value={value}
				onChange={onChange}
				chatAutoScrollEnabled
				onChangeChatAutoScrollEnabled={jest.fn()}
			/>
		</I18nProvider>,
	);
}

describe('SettingsPreferencesSection（恢复默认启动窗口）', () => {
	it('已是默认值时恢复按钮禁用', () => {
		renderSection(DEFAULT_STARTUP_WINDOW_PREFERENCE, jest.fn());
		expect(screen.getByRole('button', { name: '恢复默认启动窗口' })).toBeDisabled();
	});

	it('非默认值时恢复按钮可用，点击回写默认值', () => {
		const onChange = jest.fn();
		renderSection('agent', onChange);
		const reset = screen.getByRole('button', { name: '恢复默认启动窗口' });
		expect(reset).toBeEnabled();
		fireEvent.click(reset);
		expect(onChange).toHaveBeenCalledWith(DEFAULT_STARTUP_WINDOW_PREFERENCE);
	});
});
