/**
 * SettingsAccountPoolMappingSection — 子代理 → 账户池映射编辑区（含 inherit）。
 */
import { useI18n } from '../../i18n';
import type { MappingRow } from './SettingsAccountPoolCard.model';
import {
	AddButton,
	DeleteButton,
	EntryFields,
	EntryItem,
	EntryList,
	FieldCol,
	FieldLabel,
	Hint,
	NativeSelect,
	SectionTitle,
	TextInput,
} from './SettingsAgentRuntimeCards.styles';

type Props = {
	/** 映射行 */
	rows: readonly MappingRow[];
	/** 可选池 id */
	poolIds: readonly string[];
	/** 行变更 */
	onChange: (key: string, patch: Partial<MappingRow>) => void;
	/** 删除行 */
	onRemove: (key: string) => void;
	/** 新增行 */
	onAdd: () => void;
};

/** 子代理映射编辑区 */
export function SettingsAccountPoolMappingSection({ rows, poolIds, onChange, onRemove, onAdd }: Props) {
	const { t } = useI18n();

	return (
		<div className="ref-settings-field" data-testid="account-pool-mapping-section">
			<SectionTitle>{t('agentSettings.accountPoolMappingTitle')}</SectionTitle>
			<Hint>{t('agentSettings.accountPoolMappingHint')}</Hint>
			{rows.length === 0 ? <Hint>{t('agentSettings.accountPoolMappingEmpty')}</Hint> : null}
			<EntryList>
				{rows.map((row) => (
					<EntryItem key={row.key}>
						<EntryFields>
							<FieldCol className="ref-settings-field">
								<FieldLabel>{t('agentSettings.accountPoolMappingAgentLabel')}</FieldLabel>
								<TextInput
									type="text"
									aria-label={t('agentSettings.accountPoolMappingAgentLabel')}
									value={row.name}
									onChange={(event) => onChange(row.key, { name: event.target.value })}
								/>
							</FieldCol>
							<FieldCol className="ref-settings-field">
								<FieldLabel>{t('agentSettings.accountPoolMappingPoolLabel')}</FieldLabel>
								<NativeSelect
									aria-label={t('agentSettings.accountPoolMappingPoolLabel')}
									value={row.poolId}
									onChange={(event) => onChange(row.key, { poolId: event.target.value })}
								>
									<option value="inherit">{t('agentSettings.accountPoolMappingInherit')}</option>
									{poolIds.map((poolId) => (
										<option key={poolId} value={poolId}>
											{poolId}
										</option>
									))}
								</NativeSelect>
							</FieldCol>
							<DeleteButton type="button" onClick={() => onRemove(row.key)}>
								{t('agentSettings.accountPoolMappingRemove')}
							</DeleteButton>
						</EntryFields>
					</EntryItem>
				))}
			</EntryList>
			<AddButton type="button" onClick={onAdd}>
				{t('agentSettings.accountPoolMappingAdd')}
			</AddButton>
		</div>
	);
}
