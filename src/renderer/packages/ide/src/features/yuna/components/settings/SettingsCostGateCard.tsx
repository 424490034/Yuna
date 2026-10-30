/**
 * SettingsCostGateCard — 成本闸预算设置卡（X5）。
 * 会话/单日两档美元预算，0=不限；设置写入 AgentCustomization.costGate 分区，
 * 经 agent 域落盘后由主进程 resolveCostGateBudgets 每轮即时读取。
 */
import { useCallback, useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization, AgentCostGateSettings } from '../../types/agentSettingsTypes';

type Props = {
	/** 当前智能体配置（已合并缺省） */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 预算输入钳制：非负有限数，非法/负值归 0=不限 */
function clampBudget(raw: string): number {
	const n = Number(raw);
	if (!Number.isFinite(n) || n < 0) {
		return 0;
	}
	return n;
}

/** 成本闸预算设置卡组件 */
export function SettingsCostGateCard({ value, onChange }: Props) {
	const { t } = useI18n();

	/** 当前两档预算（未设置时回落 0=不限，与主进程 normalizeBudgetUsd 同语义） */
	const budgets = useMemo<Required<AgentCostGateSettings>>(
		() => ({
			sessionBudgetUsd: value.costGate?.sessionBudgetUsd ?? 0,
			dailyBudgetUsd: value.costGate?.dailyBudgetUsd ?? 0,
		}),
		[value.costGate],
	);

	/** 更新一档预算（0=不限；负值钳制为 0） */
	const handleBudget = useCallback(
		(key: keyof AgentCostGateSettings, raw: string) => {
			onChange({
				...value,
				costGate: { ...budgets, [key]: clampBudget(raw) },
			});
		},
		[value, budgets, onChange],
	);

	/** 会话档变更 */
	const handleSession = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => handleBudget('sessionBudgetUsd', e.target.value),
		[handleBudget],
	);

	/** 单日档变更 */
	const handleDaily = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => handleBudget('dailyBudgetUsd', e.target.value),
		[handleBudget],
	);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-cost-gate-card">
			<div className="ref-settings-agent-card-title">{t('agentSettings.costGateTitle')}</div>
			<p className="ref-settings-agent-card-desc">{t('agentSettings.costGateDesc')}</p>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('agentSettings.costGateSessionLabel')}</span>
				<input
					type="number"
					min={0}
					step="0.5"
					className="ref-settings-agent-number"
					aria-label={t('agentSettings.costGateSessionLabel')}
					value={budgets.sessionBudgetUsd}
					onChange={handleSession}
				/>
				{/* info 提示语用 field-hint 行内元素（p 不可嵌于 label，且与输入保持 6px 间距） */}
				<span className="ref-settings-field-hint" data-testid="cost-gate-session-hint">
					{budgets.sessionBudgetUsd > 0
						? t('agentSettings.costGateSessionHintActive')
						: t('agentSettings.costGateUnlimitedHint')}
				</span>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('agentSettings.costGateDailyLabel')}</span>
				<input
					type="number"
					min={0}
					step="0.5"
					className="ref-settings-agent-number"
					aria-label={t('agentSettings.costGateDailyLabel')}
					value={budgets.dailyBudgetUsd}
					onChange={handleDaily}
				/>
				<span className="ref-settings-field-hint" data-testid="cost-gate-daily-hint">
					{budgets.dailyBudgetUsd > 0
						? t('agentSettings.costGateDailyHintActive')
						: t('agentSettings.costGateUnlimitedHint')}
				</span>
			</label>
		</div>
	);
}
