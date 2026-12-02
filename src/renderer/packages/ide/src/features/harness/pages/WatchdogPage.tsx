/**
 * 值守页：自动介入做了什么、停在什么级别
 */
import React from 'react';
import { HarnessSection } from '../components/HarnessSection';
import { useSuperAgentPoll } from '../hooks/useSuperAgentPoll';
import type { HealthState } from '../../../../../../../shared/ide/superagent/constants';

/** 健康状态 → 圆点样式与中文标签 */
const HEALTH_MARK: Record<HealthState, { dot: string; label: string }> = {
	ready: { dot: 'is-active', label: '巡检正常' },
	starting: { dot: 'is-dormant', label: '巡检启动中' },
	error: { dot: 'is-error', label: '巡检报错' },
};

/**
 * 值守页组件。
 */
export const WatchdogPage: React.FC = () => {
	/** 全局状态（含值守健康与级别） */
	const { data: state, loading, error } = useSuperAgentPoll('GET state');

	/** 错误提示 */
	const errorText = error
		? error.kind === 'unreachable'
			? '后端服务不可达，请确认已启动'
			: `读取失败：${error.message}`
		: undefined;

	return (
		<>
			<HarnessSection
				title="巡检结论"
				desc="两类职责分开列：基础设施（接口报错 / 状态恢复失败）与任务级语义（有无实质进展 / 方向是否偏离）。语义判断必须给依据。"
				source="GET /ai/superagent/state → watchdog"
			>
				{errorText ? (
					<div className="harness-empty">{errorText}</div>
				) : state ? (
					<div className="harness-kv">
						<span className={`harness-dot ${HEALTH_MARK[state.watchdog.state].dot}`} />
						<span className="harness-kv-value">{HEALTH_MARK[state.watchdog.state].label}</span>
						<span className="harness-muted">上次检查 {state.watchdog.lastCheckAt}</span>
						{state.watchdog.quiet ? <span className="harness-chip">静默中</span> : null}
					</div>
				) : (
					<div className="harness-empty">{loading ? '读取中…' : '暂无巡检数据'}</div>
				)}
			</HarnessSection>

			<HarnessSection
				title="介入级别"
				desc="四级：L1 观察 / L2 软介入（发提示词）/ L3 硬介入（重试、暂停）/ L4 改配置。级别越高越需要可回溯。"
				source="GET /ai/superagent/state → watchdog.level"
			>
				{state ? (
					<div className="harness-kv">
						<span className="harness-chip">{state.watchdog.level}</span>
						<span className="harness-muted">当前值守介入上限</span>
					</div>
				) : (
					<div className="harness-empty">读取中…</div>
				)}
			</HarnessSection>

			<HarnessSection
				title="介入历史"
				desc="按时间倒序：级别、目标（来源 / 工单 / 配置块）、理由、结果。用于回答「值守为什么动了这条」。"
				source="GET /ai/superagent/decisions?kind=stop（含值守介入记录）"
			>
				<div className="harness-empty">介入历史随工单与判定记录一并提供，见评估页与执行页。</div>
			</HarnessSection>
		</>
	);
};
