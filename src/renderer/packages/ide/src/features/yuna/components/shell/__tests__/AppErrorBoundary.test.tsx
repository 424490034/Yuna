/**
 * 根错误兜底测试：子树渲染异常时展示可诊断错误页（中文缺省 + 异步语言 + 重置二次确认）；
 * 正常子树原样透出。
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AppErrorBoundary } from '../AppErrorBoundary';

/** 渲染即抛错的子组件 */
function Crash(): null {
	throw new Error('boom-render');
}

describe('AppErrorBoundary', () => {
	it('子组件渲染异常时显示中文错误页并附带技术细节', () => {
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
			expect(alert.textContent).toContain('boom-render');
			// info 缺省语言为中文（语言设置读取前）：标题、说明与操作按钮均为中文
			expect(alert.textContent).toContain('Yuna 遇到了问题');
			expect(alert.textContent).toContain('重新加载窗口');
			expect(alert.textContent).toContain('备份并重置 .yuna/');
			expect(alert.textContent).toContain('技术详情');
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

	it('重置按钮二次确认后才触发 IPC；取消不执行；语言设置读取后切换英文文案', async () => {
		const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const invoke = jest.fn().mockResolvedValue({ ok: true, backupPath: null });
		(window as unknown as { yunaShell?: unknown }).yunaShell = { invoke };
		// info 语言设置探测请求：返回英文以覆盖异步语言分支
		const fetchMock = jest.fn().mockResolvedValue({
			json: async () => ({ settings: { language: 'en' } }),
		});
		const originalFetch = globalThis.fetch;
		globalThis.fetch = fetchMock as unknown as typeof fetch;
		try {
			render(
				<AppErrorBoundary>
					<Crash />
				</AppErrorBoundary>,
			);
			// info 等待异步语言读取落地：文案切换为英文
			const alert = await waitFor(() => {
				const node = screen.getByRole('alert');
				expect(node.textContent).toContain('Yuna ran into a problem');
				return node;
			});
			// info 重置按钮首次点击只出现确认框，不触发 IPC
			const resetBtn = Array.from(alert.querySelectorAll('button')).find((b) =>
				b.textContent?.includes('Back up'),
			)!;
			fireEvent.click(resetBtn);
			expect(invoke).not.toHaveBeenCalled();
			const dialog = screen.getByRole('alertdialog');
			expect(dialog.textContent).toContain('Session history and global settings are not deleted');
			// info 取消：确认框关闭且 IPC 未调用
			fireEvent.click(
				Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Cancel')!,
			);
			expect(screen.queryByRole('alertdialog')).toBeNull();
			expect(invoke).not.toHaveBeenCalled();
			// info 再次点击并确认：IPC 恰好调用一次
			fireEvent.click(resetBtn);
			fireEvent.click(
				Array.from(screen.getByRole('alertdialog').querySelectorAll('button')).find(
					(b) => b.textContent === 'Reset now',
				)!,
			);
			await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
			expect(invoke).toHaveBeenCalledWith('workspaceAgent:resetYunaDir');
		} finally {
			consoleError.mockRestore();
			delete (window as unknown as { yunaShell?: unknown }).yunaShell;
			globalThis.fetch = originalFetch;
		}
	});
});
