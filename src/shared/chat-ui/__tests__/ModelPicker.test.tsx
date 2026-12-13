// 模型浮层测试：展开列表、选择回调、选中态与空态提示
import { fireEvent, render, screen } from '@testing-library/react';
import { ModelPicker } from '../ModelPicker';
import type { ChatUiT } from '../types';

/** 文案注入替身：直接返回缺省文案 */
const t: ChatUiT = (_key, fallback) => fallback;

describe('ModelPicker', () => {
	it('收起时不渲染列表', () => {
		render(<ModelPicker t={t} open={false} models={[]} onSelect={jest.fn()} onClose={jest.fn()} />);
		expect(screen.queryByRole('listbox')).toBeNull();
	});

	it('展开列表并标记选中项', () => {
		render(
			<ModelPicker
				t={t}
				open
				selectedId="m2"
				models={[
					{ id: 'm1', label: '模型甲', description: 'fast' },
					{ id: 'm2', label: '模型乙', description: 'pro' },
				]}
				onSelect={jest.fn()}
				onClose={jest.fn()}
			/>,
		);
		expect(screen.getByRole('option', { name: /模型乙/ })).toHaveAttribute('aria-selected', 'true');
		expect(screen.getByRole('option', { name: /模型甲/ })).toHaveAttribute('aria-selected', 'false');
	});

	it('选择模型后回调并关闭', () => {
		const onSelect = jest.fn();
		const onClose = jest.fn();
		render(
			<ModelPicker
				t={t}
				open
				models={[{ id: 'm1', label: '模型甲' }]}
				onSelect={onSelect}
				onClose={onClose}
			/>,
		);
		fireEvent.click(screen.getByRole('option', { name: /模型甲/ }));
		expect(onSelect).toHaveBeenCalledWith({ id: 'm1', label: '模型甲' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('空列表展示空态提示', () => {
		render(
			<ModelPicker t={t} open models={[]} emptyHint="未配置模型" onSelect={jest.fn()} onClose={jest.fn()} />,
		);
		expect(screen.getByText('未配置模型')).toBeInTheDocument();
	});
});
