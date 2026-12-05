/**
 * 设置字段辅助信息测试：已改/默认值徽标、风险提示、环境变量覆盖、缺数据隐藏与分组导语。
 */

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { ReactNode } from 'react';
import { I18nProvider, defaultT } from '../../../i18n';
import { resolveSettingsFieldAux } from '../../../utils/settingsFieldAux';
import { SettingsFieldAux, SettingsFieldAuxFromProvenance } from '../SettingsFieldAux';

/** 在 i18n 上下文中渲染辅助信息 */
function renderAux(node: ReactNode) {
	return render(<I18nProvider>{node}</I18nProvider>);
}

describe('SettingsFieldAux', () => {
	it('展示已改与默认值徽标', () => {
		renderAux(<SettingsFieldAux modified defaultValueText="关闭" />);
		expect(screen.getByText('已改')).toBeInTheDocument();
		expect(screen.getByText('默认 关闭')).toBeInTheDocument();
	});

	it('展示风险 warning', () => {
		renderAux(<SettingsFieldAux warning="存在风险" />);
		expect(screen.getByRole('alert')).toHaveTextContent('存在风险');
	});

	it('展示环境变量覆盖说明', () => {
		renderAux(<SettingsFieldAux envName="YUAN_HIDE_SECRETS" />);
		expect(screen.getByText('$YUAN_HIDE_SECRETS')).toBeInTheDocument();
		expect(screen.getByText('环境变量')).toBeInTheDocument();
	});

	it('缺数据时不渲染任何内容', () => {
		const { container } = renderAux(<SettingsFieldAux />);
		expect(container).toBeEmptyDOMElement();
	});

	it('展示分组导语', () => {
		renderAux(<SettingsFieldAux lead="分组导语" />);
		expect(screen.getByText('分组导语')).toHaveClass('ref-settings-lead');
	});
});

describe('SettingsFieldAuxFromProvenance', () => {
	it('无来源快照时隐藏全部辅助信息', () => {
		const { container } = renderAux(
			<SettingsFieldAuxFromProvenance settingId="agent.hideSecrets" />,
		);
		expect(container).toBeEmptyDOMElement();
	});

	it('按真实来源渲染已改、默认值与 env 覆盖', () => {
		renderAux(
			<SettingsFieldAuxFromProvenance
				settingId="agent.hideSecrets"
				entry={{
					value: true,
					provenance: 'env',
					envName: 'YUAN_HIDE_SECRETS',
					defaultValue: false,
				}}
			/>,
		);
		expect(screen.getByText('已改')).toBeInTheDocument();
		expect(screen.getByText('默认 关闭')).toBeInTheDocument();
		expect(screen.getByText('$YUAN_HIDE_SECRETS')).toBeInTheDocument();
		expect(screen.getByRole('alert')).toHaveTextContent(
			'环境变量 YUAN_HIDE_SECRETS 正在覆盖该设置',
		);
	});
});

describe('resolveSettingsFieldAux', () => {
	it('缺少来源快照时返回 null', () => {
		expect(resolveSettingsFieldAux('agent.hideSecrets', undefined, defaultT)).toBeNull();
	});

	it('仅默认来源时返回默认值徽标', () => {
		const data = resolveSettingsFieldAux(
			'agent.hideSecrets',
			{ value: false, provenance: 'default', defaultValue: false },
			defaultT,
		);
		expect(data).toEqual({
			modified: false,
			defaultValueText: '关闭',
			envName: null,
			warning: null,
		});
	});

	it('高风险生效值时返回风险提示', () => {
		const data = resolveSettingsFieldAux(
			'agent.shellPermissionMode',
			{ value: 'always', provenance: 'user', defaultValue: 'always' },
			defaultT,
		);
		expect(data?.warning).toBe(
			'当前为始终允许模式，Shell 命令将不再逐条确认。',
		);
	});

	it('无默认值、无 env、默认来源时隐藏', () => {
		expect(
			resolveSettingsFieldAux(
				'agent.hideSecrets',
				{ value: undefined, provenance: 'default' },
				defaultT,
			),
		).toBeNull();
	});
});
