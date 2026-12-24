/**
 * AgentFilePreviewRangeFooter 测试 — 续读状态条：加载入口、错误重试与二进制终止。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { AgentFilePreviewRangeFooter } from '../../../../../../../agent-chat/src/components/sidebar/AgentFilePreviewRangeFooter';

/** 渲染状态条（包裹 i18n Provider） */
function renderFooter(props: Parameters<typeof AgentFilePreviewRangeFooter>[0]) {
	return render(
		<I18nProvider>
			<AgentFilePreviewRangeFooter {...props} />
		</I18nProvider>
	);
}

describe('AgentFilePreviewRangeFooter', () => {
	it('存在更多内容时提供加载入口并触发续读', () => {
		const onLoadMore = jest.fn();
		renderFooter({
			hasMore: true,
			loading: false,
			error: null,
			binaryDetected: false,
			onLoadMore,
		});
		const button = screen.getByRole('button');
		fireEvent.click(button);
		expect(onLoadMore).toHaveBeenCalledTimes(1);
	});

	it('加载中禁用按钮防止重复触发', () => {
		const onLoadMore = jest.fn();
		renderFooter({
			hasMore: true,
			loading: true,
			error: null,
			binaryDetected: false,
			onLoadMore,
		});
		const button = screen.getByRole('button') as HTMLButtonElement;
		expect(button.disabled).toBe(true);
		fireEvent.click(button);
		expect(onLoadMore).not.toHaveBeenCalled();
	});

	it('续读失败时提供重试入口', () => {
		const onLoadMore = jest.fn();
		renderFooter({
			hasMore: true,
			loading: false,
			error: 'boom',
			binaryDetected: false,
			onLoadMore,
		});
		const button = screen.getByRole('button');
		fireEvent.click(button);
		expect(onLoadMore).toHaveBeenCalledTimes(1);
	});

	it('命中二进制时不再提供续读入口', () => {
		const onLoadMore = jest.fn();
		renderFooter({
			hasMore: false,
			loading: false,
			error: null,
			binaryDetected: true,
			onLoadMore,
		});
		expect(screen.queryByRole('button')).toBeNull();
		expect(screen.getByText('检测到二进制内容，已停止继续加载。')).toBeTruthy();
	});

	it('无续读状态时不渲染', () => {
		const { container } = renderFooter({
			hasMore: false,
			loading: false,
			error: null,
			binaryDetected: false,
			onLoadMore: jest.fn(),
		});
		expect(container.firstChild).toBeNull();
	});
});
