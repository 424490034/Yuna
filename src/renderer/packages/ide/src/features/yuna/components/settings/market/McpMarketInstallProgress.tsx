/**
 * McpMarketInstallProgress — MCP 市场安装阶段反馈。
 * 展示真实阶段（确认/下载/注册/连接/完成）、安装成功与失败回滚提示；
 * 失败态提供重试入口，重试需重新走确认弹窗后才发起请求。
 */
import { useMemo } from 'react';
import { useI18n } from '../../../i18n';
import { resolveInstallStages } from './mcpMarketInstallStages';
import type { McpInstallPhase } from './mcpMarketInstallStages';

/** 组件入参 */
export interface McpMarketInstallProgressProps {
	/** 当前安装阶段 */
	phase: McpInstallPhase;
	/** 失败后重试（重新打开确认框） */
	onRetry: () => void;
}

/** 各阶段提示文案 */
function useStageHint(phase: McpInstallPhase): string {
	const { t } = useI18n();
	return useMemo(() => {
		switch (phase.kind) {
			case 'confirm':
				return t('mcp.market.installStage.confirmHint', { name: phase.name });
			case 'installing':
				return t('mcp.market.installStage.installingHint', { name: phase.name });
			case 'done':
				return t('mcp.market.installStage.connectHint', { name: phase.name });
			default:
				return '';
		}
	}, [phase, t]);
}

/** MCP 市场安装阶段反馈 */
export function McpMarketInstallProgress({ phase, onRetry }: McpMarketInstallProgressProps) {
	const { t } = useI18n();
	// info 阶段提示文案（依当前阶段选择确认/安装中/后台连接）
	const hint = useStageHint(phase);
	// info 阶段条目状态（失败/空闲不渲染阶段条）
	const stages = useMemo(() => resolveInstallStages(phase), [phase]);
	// info 失败态：展示原因与回滚提示，并提供重试
	if (phase.kind === 'failed') {
		return (
			<div className="ref-market-error-banner" role="alert">
				<span className="ref-market-error-text">
					{t('mcp.market.installFailedDetail', { name: phase.name, error: phase.message })}
					{' '}
					{t('mcp.market.installRollback')}
				</span>
				<button type="button" className="ref-market-error-retry" onClick={onRetry}>
					{t('mcp.market.installRetry')}
				</button>
			</div>
		);
	}
	// info 空闲态不渲染任何反馈
	if (phase.kind === 'idle') {
		return null;
	}
	return (
		<div className="ref-mcp-market-install">
			{phase.kind === 'done' ? (
				<div className="ref-mcp-market-success" role="status">
					<span>{t('mcp.market.installSuccess', { name: phase.name })}</span>
					<span className="ref-mcp-market-success-scope">
						{t('mcp.market.installSuccessScope', {
							scope: t('mcp.market.installConfirm.scopeUser'),
						})}
					</span>
				</div>
			) : (
				<div className="ref-mcp-market-progress" role="status" aria-live="polite">
					<span className="ref-mcp-market-progress-dot" aria-hidden />
					<span>{hint}</span>
				</div>
			)}
			<div className="ref-mcp-market-stages" role="list" aria-label={t('mcp.market.installStage.title')}>
				{stages.map((stage) => (
					<span
						key={stage.id}
						role="listitem"
						className={`ref-mcp-market-stage is-${stage.status}`}
						data-stage={stage.id}
						data-status={stage.status}
					>
						<span className="ref-mcp-market-stage-dot" aria-hidden />
						<span className="ref-mcp-market-stage-label">
							{t(`mcp.market.installStage.${stage.id}`)}
						</span>
						<span className="ref-mcp-market-stage-status">
							{t(`mcp.market.installStage.status.${stage.status}`)}
						</span>
					</span>
				))}
			</div>
			{phase.kind === 'done' && hint ? (
				<p className="ref-mcp-market-stage-hint">{hint}</p>
			) : null}
		</div>
	);
}
