/**
 * 来源页：每个来源是否在正常工作
 */
import React, { useCallback } from 'react';
import { HarnessSection } from '../components/HarnessSection';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import { useSuperAgentAction } from '../hooks/useSuperAgentAction';
import type { HealthState } from '../../../../../../../shared/ide/superagent/constants';

/** 来源页 Props */
export interface SourcePageProps {
	/** 跳转到触发页查看被过滤事件 */
	onGoTrigger?: () => void;
	/** 跳转到设置页调整来源配置 */
	onGoSettings?: () => void;
}

/** 健康状态 → 圆点样式与中文标签 */
const HEALTH_MARK: Record<HealthState, { dot: string; label: string }> = {
	ready: { dot: 'is-active', label: '正常' },
	starting: { dot: 'is-dormant', label: '启动中' },
	error: { dot: 'is-error', label: '报错' },
};

/**
 * 来源页组件。
 */
export const SourcePage: React.FC<SourcePageProps> = ({ onGoTrigger, onGoSettings }) => {
	/** 来源列表（5 秒轮询） */
	const { data, loading, error } = useSuperAgentPoll('GET sources');
	/** 刷新某来源标签 */
	const [labelState, refreshLabels] = useSuperAgentAction('POST sources/:id/labels');

	/** 刷新标签 */
	const handleRefreshLabels = useCallback(
		(sourceId: string) => {
			void refreshLabels({ params: { id: sourceId } });
		},
		[refreshLabels],
	);

	/** 错误提示 */
	const errorText = error
		? error.kind === 'unreachable'
			? '后端服务不可达，请确认已启动'
			: `读取失败：${error.message}`
		: undefined;

	return (
		<>
			<HarnessSection
				title="来源"
				desc="每个来源一张卡：启用状态、健康、已验证事实、配置字段。开关立即生效，字段走保存条。"
				source="GET /ai/superagent/sources"
			>
				{errorText ? (
					<div className="harness-empty">{errorText}</div>
				) : data && data.length > 0 ? (
					<div className="harness-list">
						{data.map((source) => {
							const mark = HEALTH_MARK[source.health.state];
							return (
								<div key={source.id} className="harness-sourcerow">
									<div className="harness-sourcerow-head">
										<span
											className={`harness-dot ${mark.dot}`}
											role="img"
											aria-label={`健康状态：${mark.label}`}
										/>
										<span className="harness-sourcerow-title">{source.title}</span>
										<span className="harness-chip">{source.enabled ? '已启用' : '已停用'}</span>
										<span className="harness-muted">{mark.label}</span>
										<span className="harness-muted">{source.kind}</span>
										{source.health.detail ? (
											<span className={source.health.state === 'error' ? 'harness-note is-error' : 'harness-note'}>
												{source.health.detail}
											</span>
										) : null}
									</div>
									{source.facts.length > 0 ? (
										<div className="harness-sourcerow-facts">
											{source.facts.map((fact) => (
												<span key={fact.label} className="harness-kv">
													<span className="harness-muted">{fact.label}</span>
													<span className="harness-kv-value">{fact.value}</span>
												</span>
											))}
										</div>
									) : null}
									{source.counts ? (
										<div className="harness-sourcerow-counts">
											<span>收到 {source.counts.received}</span>
											<span>过滤 {source.counts.filtered}</span>
											<span>投递 {source.counts.delivered}</span>
											<span>丢弃 {source.counts.dropped}</span>
										</div>
									) : null}
									<div className="harness-sourcerow-actions">
										<button
											type="button"
											className="harness-textbtn"
											onClick={() => handleRefreshLabels(source.id)}
											disabled={labelState.busy}
										>
											{labelState.busy ? '刷新中…' : '刷新标签'}
										</button>
										{onGoSettings ? (
											<button type="button" className="harness-textbtn" onClick={onGoSettings}>
												启停与字段
											</button>
										) : null}
									</div>
								</div>
							);
						})}
					</div>
				) : loading ? (
					<div className="harness-empty">读取中…</div>
				) : (
					<div className="harness-empty">
						<span>还没有配置任何来源</span>
						{onGoSettings ? (
							<button
								type="button"
								className="harness-textbtn harness-empty-action"
								onClick={onGoSettings}
							>
								去设置添加来源
							</button>
						) : null}
					</div>
				)}
			</HarnessSection>

			<HarnessSection
				title="被过滤的 Trigger（24 小时）"
				desc="未在监听范围而被过滤的事件也留痕并带原因码，点击到触发页查看去向。"
				source="GET /ai/superagent/overview → problems(filtered)、GET /ai/superagent/threads"
			>
				<button type="button" className="harness-textbtn" onClick={onGoTrigger}>
					去触发页查看
				</button>
			</HarnessSection>

			<HarnessSection
				title="被丢弃的消息"
				desc="与上方共用同一 24 小时窗口，用于回答「用户说发了消息但 Agent 没反应」。"
				source="GET /ai/superagent/overview → flow.dropped"
			>
				<span className="harness-muted">丢弃数见概览页 24 小时漏斗。</span>
			</HarnessSection>
		</>
	);
};
