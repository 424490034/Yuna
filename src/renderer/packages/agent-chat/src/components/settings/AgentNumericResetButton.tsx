/**
 * 数值字段的「恢复默认值」纯图标按钮。
 */

import { useI18n } from '../../i18n';

/** 恢复默认图标 */
function IconReset({ className }: { className?: string }) {
	return (
		<svg className={className} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
			<path d="M3 12a9 9 0 1 0 3-6.7" strokeLinecap="round" strokeLinejoin="round" />
			<path d="M3 4v5h5" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 恢复默认按钮入参 */
export interface AgentNumericResetButtonProps {
	/** 字段展示名（用于 title/aria 定位） */
	fieldLabel: string;
	/** 点击恢复默认 */
	onClick: () => void;
}

/** 恢复默认纯图标按钮 */
export function AgentNumericResetButton({ fieldLabel, onClick }: AgentNumericResetButtonProps) {
	const { t } = useI18n();
	const label = t('agentSettings.numericFieldResetDefaultOf', { field: fieldLabel });
	return (
		<button
			type="button"
			className="ref-settings-a-numeric-reset"
			title={label}
			aria-label={label}
			onClick={onClick}
		>
			<IconReset className="ref-settings-a-numeric-reset-ico" />
		</button>
	);
}
