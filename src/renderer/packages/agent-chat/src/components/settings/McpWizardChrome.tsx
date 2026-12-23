/**
 * MCP 添加向导的阶段条与保存前审查摘要。
 * 只负责展示，阶段状态与真实表单值均由外部传入并驱动。
 */

import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { resolveMcpScopeKey, resolveMcpScopeKind } from './mcpServerMeta';
import type { McpServerConfig } from '../../types/mcpTypes';
import {
	MCP_WIZARD_PHASES,
	buildMcpWizardReviewRows,
	resolveMcpWizardPhaseStates,
	type McpWizardPhaseState,
} from './mcpWizardModel';

/** 阶段条入参 */
interface McpWizardStageBarProps {
	/** 当前步索引（0 基） */
	stepIndex: number;
}

/** 阶段条：6 段进度，当前 / 已完成 / 未开始三态 */
export function McpWizardStageBar({ stepIndex }: McpWizardStageBarProps) {
	const { t } = useI18n();
	// 阶段展示状态列表
	const states = useMemo(() => resolveMcpWizardPhaseStates(stepIndex), [stepIndex]);
	// 阶段总数（右侧 n/6 计数）
	const total = MCP_WIZARD_PHASES.length;

	return (
		<div className="ref-mcp-wizard-bar">
			<ol className="ref-mcp-wizard-stages">
				{MCP_WIZARD_PHASES.map((phase, index) => {
					// 当前段的展示状态
					const state: McpWizardPhaseState = states[index] ?? 'pending';
					return (
						<li key={phase} className={`ref-mcp-wizard-stage ref-mcp-wizard-stage--${state}`}>
							<span className="ref-mcp-wizard-stage-index">{index + 1}</span>
							<span className="ref-mcp-wizard-stage-label">{t(`mcp.wizard.step.${phase}`)}</span>
						</li>
					);
				})}
			</ol>
			<span className="ref-mcp-wizard-count">{`${stepIndex + 1}/${total}`}</span>
		</div>
	);
}

/** 审查摘要入参 */
interface McpWizardReviewProps {
	/** 当前表单配置 */
	config: McpServerConfig;
}

/** 保存前审查摘要：真实表单值 + 密钥掩码 + 范围 */
export function McpWizardReview({ config }: McpWizardReviewProps) {
	const { t } = useI18n();
	// 审查摘要行（值来自真实表单配置）
	const rows = useMemo(() => buildMcpWizardReviewRows(config), [config]);
	// 当前服务器作用范围
	const scopeKind = useMemo(() => resolveMcpScopeKind(config, 'owned'), [config]);

	return (
		<section className="ref-mcp-wizard-review">
			<h4 className="ref-settings-agent-card-title">{t('mcp.wizard.review.title')}</h4>
			<p className="ref-settings-agent-card-desc">{t('mcp.wizard.review.desc')}</p>
			<dl className="ref-mcp-wizard-review-list">
				{rows.map((row) => (
					<div key={row.key} className="ref-settings-git-field ref-mcp-wizard-review-row">
						<dt className="ref-settings-git-label">{t(`mcp.wizard.review.${row.key}`)}</dt>
						<dd className="ref-mcp-wizard-review-value">
							{row.key === 'scope'
								? t(resolveMcpScopeKey(scopeKind))
								: row.value || t('mcp.wizard.review.empty')}
						</dd>
					</div>
				))}
			</dl>
			<p className="ref-mcp-wizard-review-confirm">{t('mcp.wizard.review.confirm')}</p>
		</section>
	);
}
