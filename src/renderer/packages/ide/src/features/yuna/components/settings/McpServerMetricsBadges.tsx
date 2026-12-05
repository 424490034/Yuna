/**
 * McpServerMetricsBadges — MCP server 行的调用延迟与错误指标徽标。
 *
 * 数据来源：宿主 status 下发的 toolMetrics；无调用数据时展示占位，不伪造 0。
 */

import { useI18n } from '../../i18n';
import type { McpToolCallMetrics } from '../../types/mcpTypes';
import { formatMcpLatencyMs, hasMcpToolCalls } from './mcpServerMeta';

/** 组件入参 */
interface McpServerMetricsBadgesProps {
	/** 工具调用指标（缺失或为空时不展示真实数值） */
	metrics?: McpToolCallMetrics;
}

/** 渲染延迟徽标与错误计数徽标（错误徽标 title 展示最近错误） */
export function McpServerMetricsBadges({ metrics }: McpServerMetricsBadgesProps) {
	const { t } = useI18n();
	// info 无真实调用数据时统一走占位分支
	const hasCalls = hasMcpToolCalls(metrics);
	// info 有效指标（无调用数据时为 undefined，避免伪造 0）
	const activeMetrics = hasCalls ? metrics : undefined;
	// info 最近一次调用耗时文案
	const latencyText = formatMcpLatencyMs(activeMetrics?.lastDurationMs);
	// info 平均调用耗时文案
	const averageText = formatMcpLatencyMs(activeMetrics?.averageDurationMs);
	// info 失败次数（仅真实调用后展示）
	const failureCount = activeMetrics?.failureCount ?? 0;

	// info 延迟徽标 title：调用计数与最近/平均耗时；无数据时提示暂无调用
	const latencyTitle = activeMetrics
		? [
				`${t('mcp.metrics.title')}`,
				latencyText ? `${t('mcp.metrics.latency')}: ${latencyText}` : '',
				averageText ? `${t('mcp.metrics.average')}: ${averageText}` : '',
				`${t('mcp.metrics.success')}: ${activeMetrics.successCount}`,
				`${t('mcp.metrics.failure')}: ${activeMetrics.failureCount}`,
			]
				.filter((part) => part.length > 0)
				.join(' · ')
		: t('mcp.metrics.unavailable');

	// info 错误徽标 title：优先最近脱敏错误，其次无错误提示，无数据时占位
	const errorTitle = !activeMetrics
		? t('mcp.metrics.unavailable')
		: activeMetrics.lastError
			? `${t('mcp.metrics.lastError')}: ${activeMetrics.lastError}`
			: t('mcp.metrics.noError');

	// info 有失败时错误徽标高亮
	const errorBadgeClass = `ref-mcp-server-badge ref-mcp-server-badge--errors${
		activeMetrics && failureCount > 0 ? ' ref-mcp-server-badge--errors-active' : ''
	}`;

	return (
		<>
			<span className="ref-mcp-server-badge ref-mcp-server-badge--latency" title={latencyTitle}>
				{activeMetrics && latencyText ? latencyText : '—'}
			</span>
			<span className={errorBadgeClass} title={errorTitle}>
				{activeMetrics ? t('mcp.metrics.errors', { count: failureCount }) : '—'}
			</span>
		</>
	);
}
