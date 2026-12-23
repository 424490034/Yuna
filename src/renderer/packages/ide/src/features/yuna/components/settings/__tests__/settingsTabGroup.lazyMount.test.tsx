/**
 * settingsTabGroup.lazyMount.test — 聚合设置 tab 的惰性挂载与状态保留契约。
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useState } from 'react';
import { SettingsTabBody } from '../../../../../../../agent-chat/src/components/settings/settingsTabGroup';

/** 测试宿主：两个 tab + 一个受控输入（模拟设置值提升到父层） */
function Harness() {
	const [active, setActive] = useState<'a' | 'b'>('a');
	const [value, setValue] = useState('');
	return (
		<>
			<button type="button" onClick={() => setActive('b')}>
				to-b
			</button>
			<button type="button" onClick={() => setActive('a')}>
				to-a
			</button>
			<SettingsTabBody hidden={active !== 'a'}>
				<div>
					TAB_A
					<input aria-label="a-input" value={value} onChange={(event) => setValue(event.target.value)} />
				</div>
			</SettingsTabBody>
			<SettingsTabBody hidden={active !== 'b'}>
				<div>TAB_B</div>
			</SettingsTabBody>
		</>
	);
}

describe('SettingsTabBody 惰性挂载', () => {
	it('未激活 tab 首帧不挂载子内容，激活后才挂载', () => {
		render(<Harness />);
		expect(screen.getByText('TAB_A')).toBeInTheDocument();
		expect(screen.queryByText('TAB_B')).toBeNull();

		fireEvent.click(screen.getByText('to-b'));
		expect(screen.getByText('TAB_B')).toBeInTheDocument();
	});

	it('切走再切回保留已挂载内容与受控设置值', () => {
		render(<Harness />);
		fireEvent.change(screen.getByLabelText('a-input'), { target: { value: 'kept' } });

		fireEvent.click(screen.getByText('to-b'));
		fireEvent.click(screen.getByText('to-a'));

		expect(screen.getByLabelText('a-input')).toHaveValue('kept');
	});
});
