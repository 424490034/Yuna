/**
 * McpServerMetricsBadges 用例：延迟/错误计数展示、占位与最近错误 title。
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import type { McpToolCallMetrics } from '../../../../../../../agent-chat/src/types/mcpTypes';
import { McpServerMetricsBadges } from '../../../../../../../agent-chat/src/components/settings/McpServerMetricsBadges';

/** 渲染被测组件 */
function renderBadges(metrics?: McpToolCallMetrics) {
	return render(
		<I18nProvider>
			<McpServerMetricsBadges metrics={metrics} />
		</I18nProvider>,
	);
}

describe('McpServerMetricsBadges 调用指标展示', () => {
	it('展示最近延迟与错误计数，并以最近错误作为错误徽标 title', () => {
		renderBadges({
			successCount: 2,
			failureCount: 1,
			totalCount: 3,
			lastDurationMs: 120,
			averageDurationMs: 90,
			lastError: 'token=[redacted] failed',
		});

		expect(screen.getByText('120ms')).toBeInTheDocument();
		expect(screen.getByText('1 错误')).toBeInTheDocument();
		const errorBadge = screen.getByTitle(/最近错误/);
		expect(errorBadge).toHaveTextContent('1 错误');
		expect(errorBadge.getAttribute('title')).toContain('token=[redacted] failed');
	});

	it('无调用数据时展示占位而不是伪造 0', () => {
		renderBadges(undefined);

		const placeholders = screen.getAllByText('—');
		expect(placeholders).toHaveLength(2);
		expect(placeholders[0].getAttribute('title')).toBe('暂无调用数据');
		expect(screen.queryByText('0ms')).not.toBeInTheDocument();
		expect(screen.queryByText(/0 错误/)).not.toBeInTheDocument();
	});

	it('有调用但无错误时错误 title 展示暂无错误', () => {
		renderBadges({
			successCount: 1,
			failureCount: 0,
			totalCount: 1,
			lastDurationMs: 1000,
		});

		expect(screen.getByText('1.0s')).toBeInTheDocument();
		expect(screen.getByText('0 错误')).toBeInTheDocument();
		expect(screen.getByTitle('暂无错误')).toBeInTheDocument();
	});
});
