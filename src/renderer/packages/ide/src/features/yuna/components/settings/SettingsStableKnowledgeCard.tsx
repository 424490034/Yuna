/**
 * SettingsStableKnowledgeCard — 稳定知识块设置卡（AF5）。
 * 启用开关写入 AgentCustomization.stableKnowledge；缺省关闭时主进程
 * 冻结块获取与巩固桥接全链路空操作（行为与未接入前一致）。
 */
import { useCallback } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization } from '../../types/agentSettingsTypes';

type Props = {
	/** 当前智能体配置（已合并缺省） */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 稳定知识块设置卡组件 */
export function SettingsStableKnowledgeCard({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 当前启用态（未设置时回落关闭） */
	const enabled = value.stableKnowledge === true;

	/** 切换启用开关 */
	const handleToggle = useCallback(() => {
		onChange({ ...value, stableKnowledge: enabled !== true });
	}, [value, enabled, onChange]);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-stable-knowledge-card">
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">{t('agentSettings.stableKnowledgeTitle')}</div>
					<p className="ref-settings-agent-card-desc">{t('agentSettings.stableKnowledgeDesc')}</p>
				</div>
				<button
					type="button"
					className={`ref-settings-toggle ${enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={enabled}
					aria-label={t('agentSettings.stableKnowledgeToggleLabel')}
					onClick={handleToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</div>
		</div>
	);
}
