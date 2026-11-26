/**
 * 根错误兜底测试：子树渲染异常时展示可诊断错误页而非白屏；正常子树原样透出。
 */
import { render, screen } from '@testing-library/react';
import { AppErrorBoundary } from '../AppErrorBoundary';

/** 渲染即抛错的子组件 */
function Crash(): null {
	throw new Error('boom-render');
}

describe('AppErrorBoundary', () => {
	it('子组件渲染异常时显示错误页并附带技术细节', () => {
		// 抑制 React 预期内的错误日志
		const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		try {
			render(
				<AppErrorBoundary>
					<Crash />
				</AppErrorBoundary>,
			);
			const alert = screen.getByRole('alert');
			expect(alert).toBeTruthy();
			expect(alert.textContent).toContain('Yuna ran into a problem');
			expect(alert.textContent).toContain('boom-render');
		} finally {
			consoleError.mockRestore();
		}
	});

	it('无异常时正常渲染子组件', () => {
		render(
			<AppErrorBoundary>
				<span data-testid="child">ok</span>
			</AppErrorBoundary>,
		);
		expect(screen.getByTestId('child').textContent).toBe('ok');
	});
});
