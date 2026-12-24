/**
 * settingsDomainTabState.test — 域值同步时已访问 tab 保持挂载、表单值不丢。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useState } from 'react';
import { SettingsDomainsProvider, useGeneralSettingsDomain } from '../../../../../../../agent-chat/src/components/settings/settingsDomains';
import { SettingsTabBody } from '../../../../../../../agent-chat/src/components/settings/settingsTabGroup';
import { createSettingsPageProps } from './helpers/settingsPagePropsFixture';

/** tab 内输入：状态由组件自身持有，用于验证隐藏后仍保挂载 */
function DraftInput() {
	const [value, setValue] = useState('');
	return (
		<input aria-label="draft" value={value} onChange={(event) => setValue(event.target.value)} />
	);
}

/** 测试宿主：域值展示 + 两个保挂载 tab */
function Harness() {
	const domain = useGeneralSettingsDomain();
	const [active, setActive] = useState<'a' | 'b'>('a');
	return (
		<>
			<span data-testid="pref">{domain.startupWindowPreference}</span>
			<button type="button" onClick={() => setActive('a')}>
				to-a
			</button>
			<button type="button" onClick={() => setActive('b')}>
				to-b
			</button>
			<SettingsTabBody hidden={active !== 'a'}>
				<div>
					TAB_A
					<DraftInput />
				</div>
			</SettingsTabBody>
			<SettingsTabBody hidden={active !== 'b'}>
				<span>TAB_B</span>
			</SettingsTabBody>
		</>
	);
}

describe('域值同步与 tab 保状态', () => {
	it('域值更新即时同步，隐藏 tab 保持挂载且输入值不丢', () => {
		const base = createSettingsPageProps({ startupWindowPreference: 'system' });
		const view = render(
			<SettingsDomainsProvider value={base}>
				<Harness />
			</SettingsDomainsProvider>,
		);
		expect(screen.getByTestId('pref')).toHaveTextContent('system');

		fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'kept' } });
		fireEvent.click(screen.getByText('to-b'));
		expect(screen.getByText('TAB_B')).toBeInTheDocument();

		view.rerender(
			<SettingsDomainsProvider value={{ ...base, startupWindowPreference: 'agent' }}>
				<Harness />
			</SettingsDomainsProvider>,
		);
		expect(screen.getByTestId('pref')).toHaveTextContent('agent');

		fireEvent.click(screen.getByText('to-a'));
		expect(screen.getByText('TAB_A')).toBeInTheDocument();
		expect(screen.getByLabelText('draft')).toHaveValue('kept');
	});
});
