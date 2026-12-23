import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { VoidSelect } from '../../../../../../../agent-chat/src/components/common/VoidSelect';

// 下拉选项，供作用域挂载断言使用
const OPTIONS = [
	{ value: 'a', label: '选项 A' },
	{ value: 'b', label: '选项 B' },
];

// 渲染一个未展开的 VoidSelect，供各用例按需触发
function renderSelect(ariaLabel: string): void {
	render(<VoidSelect value="a" onChange={() => undefined} options={OPTIONS} ariaLabel={ariaLabel} />);
}

describe('VoidSelect 弹层作用域', () => {
	// 触发节点处于 .yuna-scope 内时，菜单必须挂到该作用域而不是 document.body
	it('主应用内弹层挂载到最近的 .yuna-scope', () => {
		render(
			<div className="yuna-scope" data-testid="scope">
				<VoidSelect value="a" onChange={() => undefined} options={OPTIONS} ariaLabel="作用域选择" />
			</div>
		);
		const scope = screen.getByTestId('scope');
		fireEvent.click(screen.getByRole('button', { name: '作用域选择' }));

		const menu = screen.getByRole('listbox');
		expect(menu.parentElement).toBe(scope);
	});

	// 无 .yuna-scope 祖先时保持原有行为，弹层仍挂到 document.body
	it('独立页无作用域时弹层回退到 document.body', () => {
		renderSelect('独立页选择');
		fireEvent.click(screen.getByRole('button', { name: '独立页选择' }));

		const menu = screen.getByRole('listbox');
		expect(menu.parentElement).toBe(document.body);
	});
});
