/**
 * SettingsCostGateCard — 成本闸预算设置卡（X5）。
 * 会话/单日两档预算（全局币种），0=不限；设置写入 AgentCustomization.costGate 分区，
 * 经 agent 域落盘后由主进程 resolveCostGateBudgets 每轮即时读取。
 */
import { useCallback, useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import { convertPriceAmount, isPriceCurrency } from '../../../../../../../../shared/ide/petPricing';
import { usePricingCurrency } from '../../hooks/usePricingCurrency';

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

	/** 全局币种与汇率（预算卡按全局币种显示/输入） */
	const { currency, usdToCny, loaded } = usePricingCurrency();
	/** 存量预算币种（缺失按美元迁移） */
	const storedCurrency = isPriceCurrency(value.costGate?.currency)
		? value.costGate?.currency ?? 'USD'
		: 'USD';
	/** 展示币种（设置未就绪时按存量币种展示，避免误换算） */
	const displayCurrency = loaded ? currency : storedCurrency;
	/** 币种展示文案 */
	const currencyLabel = t(
		displayCurrency === 'CNY'
			? 'settings.models.pricing.currencyCny'
			: 'settings.models.pricing.currencyUsd'
	);

	/** 当前两档预算（存量数值按当前汇率换算到展示币种） */
	const budgets = useMemo(() => {
		const stored = value.costGate;
		return {
			sessionBudget: convertPriceAmount(
				stored?.sessionBudget ?? 0,
				storedCurrency,
				displayCurrency,
				usdToCny
			),
			dailyBudget: convertPriceAmount(
				stored?.dailyBudget ?? 0,
				storedCurrency,
				displayCurrency,
				usdToCny
			),
		};
	}, [value.costGate, storedCurrency, displayCurrency, usdToCny]);

	/** 更新一档预算（0=不限；负值钳制为 0；按全局币种落盘） */
	const handleBudget = useCallback(
		(key: 'sessionBudget' | 'dailyBudget', raw: string) => {
			onChange({
				...value,
				costGate: {
					...(loaded ? { currency } : value.costGate?.currency ? { currency: value.costGate.currency } : {}),
					...budgets,
					[key]: clampBudget(raw),
				},
			});
		},
		[value, budgets, onChange, currency, loaded],
	);

	/** 会话档变更 */
	const handleSession = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => handleBudget('sessionBudget', e.target.value),
		[handleBudget],
	);

	/** 单日档变更 */
	const handleDaily = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => handleBudget('dailyBudget', e.target.value),
		[handleBudget],
	);

	return (
		<div className="ref-settings-agent-card" data-testid="settings-cost-gate-card">
			<div className="ref-settings-agent-card-title">{t('agentSettings.costGateTitle')}</div>
			<p className="ref-settings-agent-card-desc">{t('agentSettings.costGateDesc', { currency: currencyLabel })}</p>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('agentSettings.costGateSessionLabel', { currency: currencyLabel })}</span>
				<input
					type="number"
					min={0}
					step="0.5"
					className="ref-settings-agent-number"
					aria-label={t('agentSettings.costGateSessionLabel', { currency: currencyLabel })}
					value={budgets.sessionBudget}
					onChange={handleSession}
				/>
				{/* info 提示语用 field-hint 行内元素（p 不可嵌于 label，且与输入保持 6px 间距） */}
				<span className="ref-settings-field-hint" data-testid="cost-gate-session-hint">
					{budgets.sessionBudget > 0
						? t('agentSettings.costGateSessionHintActive')
						: t('agentSettings.costGateUnlimitedHint')}
				</span>
			</label>
			<label className="ref-settings-field ref-settings-field--compact">
				<span>{t('agentSettings.costGateDailyLabel', { currency: currencyLabel })}</span>
				<input
					type="number"
					min={0}
					step="0.5"
					className="ref-settings-agent-number"
					aria-label={t('agentSettings.costGateDailyLabel', { currency: currencyLabel })}
					value={budgets.dailyBudget}
					onChange={handleDaily}
				/>
				<span className="ref-settings-field-hint" data-testid="cost-gate-daily-hint">
					{budgets.dailyBudget > 0
						? t('agentSettings.costGateDailyHintActive')
						: t('agentSettings.costGateUnlimitedHint')}
				</span>
			</label>
		</div>
	);
}
