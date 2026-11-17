/**
 * SettingsAccountPoolCard — 子代理账户池设置卡（池增删改 / 默认池 / 子代理映射 / 运行时统计）。
 *
 * 设置写入 AgentCustomization.accountPools，经 agent 域落盘后由账户池服务即时读取；
 * 未配置池时保持主会话账户轮转语义不变。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AgentCustomization } from '../../types/agentSettingsTypes';
import { useOpenClawAccounts } from '../../hooks/useOpenClawAccounts';
import { VoidSelect } from '../common/VoidSelect';
import { SettingsAccountPoolEditor } from './SettingsAccountPoolEditor';
import { SettingsAccountPoolMappingSection } from './SettingsAccountPoolMappingSection';
import { SettingsAccountPoolStatsSection } from './SettingsAccountPoolStatsSection';
import {
	buildAccountPoolsSettings,
	buildMappingRows,
	createEmptyPoolRow,
	newMappingRowKey,
	rowFromDefinition,
	type MappingRow,
	type PoolRow,
} from './SettingsAccountPoolCard.model';
import {
	AddButton,
	Card,
	Desc,
	EmptyNote,
	EntryList,
	ErrorNote,
	FieldCol,
	FieldLabel,
	HeadRow,
	Hint,
	SaveButton,
	SaveRow,
	SectionTitle,
	Title,
} from './SettingsAgentRuntimeCards.styles';

type Props = {
	/** 当前智能体设置（已合并缺省值） */
	value: AgentCustomization;
	/** 设置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 保存 loading 反馈时长（覆盖 agent 域 500ms debounce 落盘窗口） */
const SAVE_FEEDBACK_MS = 600;

/** 子代理账户池设置卡 */
export function SettingsAccountPoolCard({ value, onChange }: Props) {
	const { t } = useI18n();
	const { accounts, loading: accountsLoading, refresh } = useOpenClawAccounts();

	/** 账户池编辑行（初次挂载读取设置，编辑过程不落盘） */
	const [rows, setRows] = useState<PoolRow[]>(() =>
		Object.entries(value.accountPools?.pools ?? {}).map(([id, definition]) =>
			rowFromDefinition(id, definition),
		),
	);
	/** 子代理映射行 */
	const [mappingRows, setMappingRows] = useState<MappingRow[]>(() =>
		buildMappingRows(
			(value.subagents ?? []).map((item) => item.name),
			value.accountPools?.subagentPools,
		),
	);
	/** 缺省池 */
	const [defaultPoolId, setDefaultPoolId] = useState<string>(value.accountPools?.defaultPoolId ?? '');
	/** 校验错误 */
	const [validationError, setValidationError] = useState<string | null>(null);
	/** 保存反馈 */
	const [saving, setSaving] = useState(false);
	const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	// 卸载清理保存反馈计时器
	useEffect(() => {
		return () => {
			if (saveTimerRef.current) {
				clearTimeout(saveTimerRef.current);
			}
		};
	}, []);

	/** 可选账户（id + 展示名） */
	const accountOptions = useMemo(
		() =>
			accounts
				.map((account) => ({
					id: (account.id ?? '').trim(),
					label: (account.name ?? '').trim() || (account.id ?? '').trim(),
				}))
				.filter((account) => account.id !== ''),
		[accounts],
	);
	/** 已知账户集合（账户列表不可用时为空集合，跳过存在性校验） */
	const knownAccountIds = useMemo(
		() => new Set(accountOptions.map((account) => account.id)),
		[accountOptions],
	);
	/** 当前池 id 列表 */
	const poolIds = useMemo(
		() => [...new Set(rows.map((row) => row.id.trim()).filter((id) => id !== ''))],
		[rows],
	);

	/** 账户池行变更（id 改名时同步默认池与映射引用） */
	const handleRowChange = useCallback(
		(key: string, patch: Partial<PoolRow>) => {
			const current = rows.find((row) => row.key === key);
			if (current && patch.id !== undefined && patch.id !== current.id) {
				const oldId = current.id;
				setDefaultPoolId((prev) => (prev === oldId ? patch.id ?? '' : prev));
				setMappingRows((prev) =>
					prev.map((item) => (item.poolId === oldId ? { ...item, poolId: patch.id ?? 'inherit' } : item)),
				);
			}
			setRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
		},
		[rows],
	);

	/** 删除账户池行（同步清理默认池与映射引用） */
	const handleRemoveRow = useCallback(
		(key: string) => {
			const target = rows.find((row) => row.key === key);
			const removedId = target?.id ?? '';
			setRows((prev) => prev.filter((row) => row.key !== key));
			if (removedId) {
				setDefaultPoolId((prev) => (prev === removedId ? '' : prev));
				setMappingRows((prev) =>
					prev.map((item) => (item.poolId === removedId ? { ...item, poolId: 'inherit' } : item)),
				);
			}
		},
		[rows],
	);

	/** 新增账户池行 */
	const handleAddRow = useCallback(() => {
		setRows((prev) => [...prev, createEmptyPoolRow()]);
	}, []);

	/** 映射行变更 */
	const handleMappingChange = useCallback((key: string, patch: Partial<MappingRow>) => {
		setMappingRows((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
	}, []);

	/** 删除映射行 */
	const handleMappingRemove = useCallback((key: string) => {
		setMappingRows((prev) => prev.filter((row) => row.key !== key));
	}, []);

	/** 新增映射行（默认继承主会话） */
	const handleMappingAdd = useCallback(() => {
		setMappingRows((prev) => [...prev, { key: newMappingRowKey(), name: '', poolId: 'inherit' }]);
	}, []);

	/** 保存：前端严格校验后整体提交，loading 覆盖落盘反馈窗口 */
	const handleSave = useCallback(() => {
		if (saving) {
			return;
		}
		const result = buildAccountPoolsSettings({
			rows,
			mappingRows,
			defaultPoolId,
			knownAccountIds,
		});
		if (!result.ok || !result.settings) {
			setValidationError(result.error ?? t('agentSettings.accountPoolInvalid'));
			return;
		}
		setValidationError(null);
		onChange({ ...value, accountPools: result.settings });
		setSaving(true);
		if (saveTimerRef.current) {
			clearTimeout(saveTimerRef.current);
		}
		saveTimerRef.current = setTimeout(() => setSaving(false), SAVE_FEEDBACK_MS);
	}, [saving, rows, mappingRows, defaultPoolId, knownAccountIds, value, onChange, t]);

	return (
		<Card data-testid="settings-account-pool-card">
			<HeadRow>
				<div>
					<Title>{t('agentSettings.accountPoolTitle')}</Title>
					<Desc>{t('agentSettings.accountPoolDesc')}</Desc>
				</div>
				<AddButton type="button" onClick={handleAddRow}>
					{t('agentSettings.accountPoolAdd')}
				</AddButton>
			</HeadRow>

			<SectionTitle>{t('agentSettings.accountPoolListTitle')}</SectionTitle>
			<Hint>{t('agentSettings.accountPoolListHint')}</Hint>
			{rows.length === 0 ? (
				<EmptyNote>{t('agentSettings.accountPoolEmpty')}</EmptyNote>
			) : (
				<EntryList>
					{rows.map((row) => (
						<SettingsAccountPoolEditor
							key={row.key}
							row={row}
							accountOptions={accountOptions}
							onChange={(patch) => handleRowChange(row.key, patch)}
							onRemove={() => handleRemoveRow(row.key)}
						/>
					))}
				</EntryList>
			)}

			<FieldCol className="ref-settings-field">
				<FieldLabel>{t('agentSettings.accountPoolDefaultLabel')}</FieldLabel>
				<VoidSelect
					ariaLabel={t('agentSettings.accountPoolDefaultLabel')}
					value={defaultPoolId}
					onChange={setDefaultPoolId}
					options={[
						{ value: '', label: t('agentSettings.accountPoolDefaultNone') },
						...poolIds.map((poolId) => ({ value: poolId, label: poolId })),
					]}
				/>
				<Hint>{t('agentSettings.accountPoolDefaultHint')}</Hint>
			</FieldCol>

			<SettingsAccountPoolMappingSection
				rows={mappingRows}
				poolIds={poolIds}
				onChange={handleMappingChange}
				onRemove={handleMappingRemove}
				onAdd={handleMappingAdd}
			/>

			<SettingsAccountPoolStatsSection poolIds={poolIds} />

			{validationError ? <ErrorNote data-testid="account-pool-validation-error">{validationError}</ErrorNote> : null}
			{accountsLoading ? <Hint>{t('agentSettings.accountPoolAccountsLoading')}</Hint> : null}
			<SaveRow>
				<AddButton type="button" disabled={accountsLoading} onClick={() => void refresh()}>
					{t('agentSettings.accountPoolRefreshAccounts')}
				</AddButton>
				<SaveButton type="button" disabled={saving} onClick={handleSave}>
					{saving ? t('agentSettings.accountPoolSaving') : t('agentSettings.accountPoolSave')}
				</SaveButton>
			</SaveRow>
		</Card>
	);
}
