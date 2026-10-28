/**
 * OperatingFloor 联网开关测试：
 * 受控组件只报告下一次状态；本地 hook 维护按轮开关并支持翻转。
 */
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { OperatingFloorWebSearchToggle } from '../components/OperatingFloorWebSearchToggle';
import { useOperatingFloorWebSearch } from '../hooks/useOperatingFloorWebSearch';

describe('OperatingFloorWebSearchToggle', () => {
	it('受控展示当前状态并回传翻转值', () => {
		const onChange = jest.fn();
		const { rerender } = render(
			<OperatingFloorWebSearchToggle value={false} onChange={onChange} />,
		);

		const button = screen.getByRole('button', { name: /联网/ });
		expect(button).toHaveAttribute('aria-pressed', 'false');
		fireEvent.click(button);
		expect(onChange).toHaveBeenCalledWith(true);

		rerender(<OperatingFloorWebSearchToggle value onChange={onChange} />);
		expect(screen.getByRole('button', { name: /联网/ })).toHaveAttribute(
			'aria-pressed',
			'true',
		);
		fireEvent.click(screen.getByRole('button', { name: /联网/ }));
		expect(onChange).toHaveBeenLastCalledWith(false);
	});

	it('禁用时不触发切换回调', () => {
		const onChange = jest.fn();
		render(<OperatingFloorWebSearchToggle value={false} onChange={onChange} disabled />);

		fireEvent.click(screen.getByRole('button', { name: /联网/ }));
		expect(onChange).not.toHaveBeenCalled();
	});
});

describe('useOperatingFloorWebSearch', () => {
	it('默认关闭并支持翻转与显式写入', () => {
		const { result } = renderHook(() => useOperatingFloorWebSearch());

		expect(result.current.webSearch).toBe(false);
		act(() => result.current.toggleWebSearch());
		expect(result.current.webSearch).toBe(true);

		act(() => result.current.setWebSearch(false));
		expect(result.current.webSearch).toBe(false);
	});

	it('支持宿主指定初始值', () => {
		const { result } = renderHook(() => useOperatingFloorWebSearch(true));

		expect(result.current.webSearch).toBe(true);
	});
});
