/**
 * SettingsAccountPoolEditor — 单个账户池编辑抽屉（id / 标签 / 账户多选 / 三档上限）。
 * 抽屉内使用独立草稿，保存后由父级写回本地行态，取消直接丢弃。
 */
import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import type { PoolRow } from './SettingsAccountPoolCard.model';
import {
	AccountChip,
	AccountPicker,
	AddButton,
	FieldCol,
	FieldLabel,
	Hint,
	NumberInput,
	SaveButton,
	SaveRow,
	TextInput,
} from './SettingsAgentRuntimeCards.styles';
import { SettingsOverlayDrawer } from './SettingsOverlayShells';

type Props = {
	/** 是否打开 */
	open: boolean;
	/** 编辑模式（新增/编辑） */
	mode: 'create' | 'edit';
	/** 当前草稿行（null 表示未就绪） */
	row: PoolRow | null;
	/** 可选账户（id + 展示名） */
	accountOptions: ReadonlyArray<{ id: string; label: string }>;
	/** 草稿变更 */
	onChangeRow: (patch: Partial<PoolRow>) => void;
	/** 确认保存 */
	onSave: () => void;
	/** 取消关闭 */
	onCancel: () => void;
};

/** 账户池编辑抽屉 */
export function SettingsAccountPoolEditor({
	open,
	mode,
	row,
	accountOptions,
	onChangeRow,
	onSave,
	onCancel,
}: Props) {
	const { t } = useI18n();

	/** 可选账户：已选但不在当前账户列表中的旧账户保留展示（避免静默丢失） */
	const options = useMemo(() => {
		const seen = new Set(accountOptions.map((item) => item.id));
		const known = [...accountOptions];
		for (const accountId of row?.accounts ?? []) {
			if (!seen.has(accountId)) {
				known.push({ id: accountId, label: accountId });
			}
		}
		return known;
	}, [accountOptions, row]);

	if (!row) {
		return null;
	}

	// info 提升为非空常量，保证闭包内类型收窄稳定
	const currentRow = row;

	/** 切换账户选中态 */
	const toggleAccount = (accountId: string): void => {
		const selected = currentRow.accounts.includes(accountId);
		onChangeRow({
			accounts: selected
				? currentRow.accounts.filter((item) => item !== accountId)
				: [...currentRow.accounts, accountId],
		});
	};

	return (
		<SettingsOverlayDrawer
			open={open}
			title={`${t('agentSettings.accountPoolTitle')} · ${
				mode === 'create' ? t('agentSettings.new') : t('common.edit')
			}`}
			width={560}
			onClose={onCancel}
		>
			<div>
				<div className="ref-settings-tool-perm-rule-fields">
					<FieldCol className="ref-settings-field">
						<FieldLabel>{t('agentSettings.accountPoolIdLabel')}</FieldLabel>
						<TextInput
							type="text"
							aria-label={t('agentSettings.accountPoolIdLabel')}
							value={row.id}
							onChange={(event) => onChangeRow({ id: event.target.value })}
						/>
					</FieldCol>
					<FieldCol className="ref-settings-field">
						<FieldLabel>{t('agentSettings.accountPoolLabelLabel')}</FieldLabel>
						<TextInput
							type="text"
							aria-label={t('agentSettings.accountPoolLabelLabel')}
							value={row.label}
							onChange={(event) => onChangeRow({ label: event.target.value })}
						/>
					</FieldCol>
				</div>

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

				<div className="ref-settings-tool-perm-rule-fields">
					<FieldCol className="ref-settings-field">
						<FieldLabel>{t('agentSettings.accountPoolConcurrentLabel')}</FieldLabel>
						<NumberInput
							type="number"
							min={0}
							step={1}
							aria-label={t('agentSettings.accountPoolConcurrentLabel')}
							value={row.maxConcurrent}
							onChange={(event) => onChangeRow({ maxConcurrent: event.target.value })}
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
							onChange={(event) => onChangeRow({ maxPerMinute: event.target.value })}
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
							onChange={(event) => onChangeRow({ maxPerSession: event.target.value })}
						/>
					</FieldCol>
				</div>
				<Hint>{t('agentSettings.accountPoolLimitsHint')}</Hint>
			</div>

			<SaveRow>
				<AddButton type="button" onClick={onCancel}>
					{t('common.cancel')}
				</AddButton>
				<SaveButton type="button" onClick={onSave}>
					{t('common.save')}
				</SaveButton>
			</SaveRow>
		</SettingsOverlayDrawer>
	);
}
