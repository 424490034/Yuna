/**
 * SettingsAccountPoolEditor — 单个账户池编辑行（id / 标签 / 账户多选 / 三档上限）。
 */
import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { PoolRow } from './SettingsAccountPoolCard.model';
import {
	AccountChip,
	AccountPicker,
	DeleteButton,
	EntryFields,
	EntryItem,
	FieldCol,
	FieldLabel,
	Hint,
	NumberInput,
	TextInput,
} from './SettingsAgentRuntimeCards.styles';

type Props = {
	/** 当前行 */
	row: PoolRow;
	/** 可选账户（id + 展示名） */
	accountOptions: ReadonlyArray<{ id: string; label: string }>;
	/** 行变更 */
	onChange: (patch: Partial<PoolRow>) => void;
	/** 删除该行 */
	onRemove: () => void;
};

/** 账户池编辑行 */
export function SettingsAccountPoolEditor({ row, accountOptions, onChange, onRemove }: Props) {
	const { t } = useI18n();

	/** 可选账户：已选但不在当前账户列表中的旧账户保留展示（避免静默丢失） */
	const options = useMemo(() => {
		const seen = new Set(accountOptions.map((item) => item.id));
		const known = [...accountOptions];
		for (const accountId of row.accounts) {
			if (!seen.has(accountId)) {
				known.push({ id: accountId, label: accountId });
			}
		}
		return known;
	}, [accountOptions, row.accounts]);

	/** 切换账户选中态 */
	const toggleAccount = (accountId: string): void => {
		const selected = row.accounts.includes(accountId);
		onChange({
			accounts: selected
				? row.accounts.filter((item) => item !== accountId)
				: [...row.accounts, accountId],
		});
	};

	return (
		<EntryItem data-testid={`account-pool-row-${row.key}`}>
			<EntryFields>
				<FieldCol className="ref-settings-field">
					<FieldLabel>{t('agentSettings.accountPoolIdLabel')}</FieldLabel>
					<TextInput
						type="text"
						aria-label={t('agentSettings.accountPoolIdLabel')}
						value={row.id}
						onChange={(event) => onChange({ id: event.target.value })}
					/>
				</FieldCol>
				<FieldCol className="ref-settings-field">
					<FieldLabel>{t('agentSettings.accountPoolLabelLabel')}</FieldLabel>
					<TextInput
						type="text"
						aria-label={t('agentSettings.accountPoolLabelLabel')}
						value={row.label}
						onChange={(event) => onChange({ label: event.target.value })}
					/>
				</FieldCol>
				<DeleteButton type="button" onClick={onRemove}>
					{t('agentSettings.accountPoolRemove')}
				</DeleteButton>
			</EntryFields>

			<div className="ref-settings-field">
				<FieldLabel>{t('agentSettings.accountPoolAccountsLabel')}</FieldLabel>
				<AccountPicker>
					{options.map((account) => (
						<AccountChip
							key={account.id}
							type="button"
							className={row.accounts.includes(account.id) ? 'is-on' : ''}
							aria-pressed={row.accounts.includes(account.id)}
							onClick={() => toggleAccount(account.id)}
						>
							{account.label}
						</AccountChip>
					))}
				</AccountPicker>
				<Hint>{t('agentSettings.accountPoolAccountsHint')}</Hint>
			</div>

			<EntryFields>
				<FieldCol className="ref-settings-field">
					<FieldLabel>{t('agentSettings.accountPoolConcurrentLabel')}</FieldLabel>
					<NumberInput
						type="number"
						min={0}
						step={1}
						aria-label={t('agentSettings.accountPoolConcurrentLabel')}
						value={row.maxConcurrent}
						onChange={(event) => onChange({ maxConcurrent: event.target.value })}
					/>
				</FieldCol>
				<FieldCol className="ref-settings-field">
					<FieldLabel>{t('agentSettings.accountPoolPerMinuteLabel')}</FieldLabel>
					<NumberInput
						type="number"
						min={0}
						step={1}
						aria-label={t('agentSettings.accountPoolPerMinuteLabel')}
						value={row.maxPerMinute}
						onChange={(event) => onChange({ maxPerMinute: event.target.value })}
					/>
				</FieldCol>
				<FieldCol className="ref-settings-field">
					<FieldLabel>{t('agentSettings.accountPoolPerSessionLabel')}</FieldLabel>
					<NumberInput
						type="number"
						min={0}
						step={1}
						aria-label={t('agentSettings.accountPoolPerSessionLabel')}
						value={row.maxPerSession}
						onChange={(event) => onChange({ maxPerSession: event.target.value })}
					/>
				</FieldCol>
			</EntryFields>
			<Hint>{t('agentSettings.accountPoolLimitsHint')}</Hint>
		</EntryItem>
	);
}
