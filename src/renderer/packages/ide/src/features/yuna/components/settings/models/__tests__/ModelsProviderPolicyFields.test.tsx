/**
 * ModelsProviderPolicyFields.test — provider 策略字段渲染与变更回调
 * 覆盖：缺省占位、已有策略回填、输入触发变更回调
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { ModelsProviderPolicyFields } from '../../../../../../../../agent-chat/src/components/settings/models/ModelsProviderPolicyFields';
import type { ProviderPolicySetting } from '../../../../../../../../agent-chat/src/types/providerPolicyTypes';

/** 渲染策略字段（可注入已有策略与变更回调） */
function renderFields(policy: ProviderPolicySetting | undefined, onChange: (next: ProviderPolicySetting) => void) {
	return render(
		<I18nProvider>
			<ModelsProviderPolicyFields policy={policy} onChange={onChange} />
		</I18nProvider>,
	);
}

describe('ModelsProviderPolicyFields', () => {
	it('缺省时展示占位且无值', () => {
		renderFields(undefined, jest.fn());
		const disabledInput = screen.getByPlaceholderText(/服务维护中/);
		const warningInput = screen.getByPlaceholderText(/可能导致账号封禁/);
		expect(disabledInput).toHaveValue('');
		expect(warningInput).toHaveValue('');
	});

	it('已有策略回填到输入框', () => {
		renderFields({ disabledReason: '维护中', loginWarning: '存在风险' }, jest.fn());
		expect(screen.getByDisplayValue('维护中')).toBeInTheDocument();
		expect(screen.getByDisplayValue('存在风险')).toBeInTheDocument();
	});

	it('输入风险文案时携带完整策略回调', () => {
		const onChange = jest.fn();
		renderFields({ loginWarning: '存在风险' }, onChange);
		fireEvent.change(screen.getByDisplayValue('存在风险'), { target: { value: '维护中' } });
		expect(onChange).toHaveBeenCalledWith({ loginWarning: '维护中' });
	});
});
