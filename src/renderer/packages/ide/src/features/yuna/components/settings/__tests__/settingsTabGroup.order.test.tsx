/**
 * settingsTabGroup.order.test — Tab 栏按显式顺序常量排序，缺失项安全保留在末尾。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SettingsTabGroup } from '../../../../../../../agent-chat/src/components/settings/settingsTabGroup';

describe('SettingsTabGroup 顺序常量驱动', () => {
	it('按显式常量排序，常量未声明的 tab 保留在末尾', () => {
		const tabs = [
			{ id: 'b', label: 'B' },
			{ id: 'a', label: 'A' },
			{ id: 'c', label: 'C' },
		];
		render(
			<SettingsTabGroup
				tabs={tabs}
				order={['c', 'a']}
				active="b"
				onChange={() => {}}
				ariaLabel="tabs"
			/>,
		);
		expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['C', 'A', 'B']);
	});

	it('未提供顺序常量时沿用传入顺序', () => {
		const tabs = [
			{ id: 'b', label: 'B' },
			{ id: 'a', label: 'A' },
		];
		render(
			<SettingsTabGroup tabs={tabs} active="b" onChange={() => {}} ariaLabel="tabs" />,
		);
		expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['B', 'A']);
	});
});
