/**
 * SettingsCompactionThresholdsCard — 按模型压缩阈值覆盖设置卡（技术债 #9）。
 * enabled 开关即时提交；条目编辑移入抽屉，打开时用当前值快照初始化，
 * 抽屉内「保存」统一提交（非法行剔除 + 数字钳制），「取消」直接丢弃草稿；
 * 写入 AgentCustomization.compactionModelThresholds，经 agent 域落盘后由主进程按模型匹配消费。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type {
	AgentCompactionModelThresholdEntry,
	AgentCompactionModelThresholdsSettings,
	AgentCustomization,
} from '../../types/agentSettingsTypes';
import {
	newRowId,
	rowFromEntry,
	toEntry,
	type ThresholdRow,
} from './SettingsCompactionThresholdsCard.model';
import {
	AddButton,
	Desc,
	DeleteButton,
	EmptyNote,
	EntryFields,
	EntryItem,
	EntryList,
	FieldCol,
	FieldHint,
	FieldLabel,
	HeadRow,
	MatchHint,
	MatchInput,
	NumberInput,
	SaveButton,
	SaveRow,
	Card as CardBox,
	Title,
} from './SettingsCompactionThresholdsCard.styles';
import { SettingsOverlayDrawer } from './SettingsOverlayShells';

type Props = {
	/** 当前智能体配置（已合并缺省） */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 保存 loading 时长（覆盖父级 agent 域 500ms debounce 落盘窗口，保证「操作正在执行」可感知） */
const SAVE_FEEDBACK_MS = 600;

/** 按模型压缩阈值覆盖设置卡组件 */
export function SettingsCompactionThresholdsCard({ value, onChange }: Props) {
	const { t } = useI18n();

	// info 抽屉开关
	const [open, setOpen] = useState(false);
	// info 抽屉内本地行状态：输入过程不落盘，打开时按当前值快照初始化
	const [rows, setRows] = useState<ThresholdRow[]>([]);
	// info 保存 loading（覆盖父级 debounce 落盘窗口的反馈时长）
	const [saving, setSaving] = useState(false);
	const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	// info 卸载清理保存反馈计时器（避免泄漏与卸载后 setState）
	useEffect(() => {
		return () => {
			if (saveTimerRef.current) {
				clearTimeout(saveTimerRef.current);
			}
		};
	}, []);

	/** 当前覆盖开关（缺省关闭） */
	const enabled = value.compactionModelThresholds?.enabled === true;

	/** 已保存条目（用于卡片摘要展示，随阈值设置引用稳定） */
	const savedEntries = useMemo(
		() => value.compactionModelThresholds?.entries ?? [],
		[value.compactionModelThresholds],
	);

	/** 行派生的合法条目（抽屉空态提示与保存载荷同口径） */
	const validEntries = useMemo(
		() => rows.map(toEntry).filter((entry): entry is AgentCompactionModelThresholdEntry => entry !== null),
		[rows],
	);

	/** 切换覆盖开关（离散动作即时提交，条目载荷沿用已保存值不触碰抽屉草稿） */
	const handleToggle = useCallback(() => {
		const section: AgentCompactionModelThresholdsSettings = {
			...(value.compactionModelThresholds ?? {}),
			enabled: !enabled,
		};
		onChange({ ...value, compactionModelThresholds: section });
	}, [value, enabled, onChange]);

	/** 打开抽屉并按当前值快照初始化草稿 */
	const openEditor = useCallback(() => {
		setRows(savedEntries.map(rowFromEntry));
		setOpen(true);
	}, [savedEntries]);

	/** 关闭抽屉（未保存草稿直接丢弃） */
	const closeEditor = useCallback(() => {
		if (saving) {
			return;
		}
		setOpen(false);
	}, [saving]);

	/** 新增空行 */
	const handleAdd = useCallback(() => {
		setRows((prev) => [...prev, { id: newRowId(), match: '', threshold: '', fixedTokens: '' }]);
	}, []);

	/** 行字段变更（仅本地态） */
	const handleRowChange = useCallback((id: string, patchRow: Partial<Omit<ThresholdRow, 'id'>>) => {
		setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patchRow } : row)));
	}, []);

	/** 删除行（仅本地态，随保存统一落盘） */
	const handleRemove = useCallback((id: string) => {
		setRows((prev) => prev.filter((row) => row.id !== id));
	}, []);

	/** 保存：合法条目整表提交（空数组=清空覆盖），loading 覆盖落盘反馈后关闭抽屉 */
	const handleSave = useCallback(() => {
		if (saving) {
			return;
		}
		const section: AgentCompactionModelThresholdsSettings = {
			...(value.compactionModelThresholds ?? {}),
			enabled,
			entries: validEntries,
		};
		onChange({ ...value, compactionModelThresholds: section });
		setSaving(true);
		if (saveTimerRef.current) {
			clearTimeout(saveTimerRef.current);
		}
		saveTimerRef.current = setTimeout(() => {
			setSaving(false);
			setOpen(false);
		}, SAVE_FEEDBACK_MS);
	}, [saving, value, enabled, validEntries, onChange]);

	return (
		<CardBox data-testid="settings-compaction-thresholds-card">
			<HeadRow>
				<Title>{t('agentSettings.compactionThresholdsTitle')}</Title>
				<button
					type="button"
					className={`ref-settings-toggle ${enabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={enabled}
					aria-label={t('agentSettings.compactionThresholdsToggleLabel')}
					onClick={handleToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</HeadRow>
			<Desc>{t('agentSettings.compactionThresholdsDesc')}</Desc>
			<MatchHint>{t('agentSettings.compactionThresholdsMatchHint')}</MatchHint>
			{savedEntries.length === 0 ? (
				<EmptyNote data-testid="compaction-thresholds-empty">
					{t('agentSettings.compactionThresholdsEmpty')}
				</EmptyNote>
			) : (
				<EntryList>
					{savedEntries.map((entry, index) => (
						<EntryItem key={`${entry.match}-${index}`}>
							<span className="ref-settings-agent-card-title">{entry.match}</span>
							<FieldHint>
								{entry.threshold !== undefined
									? `${t('agentSettings.compactionThresholdsThresholdLabel')}: ${entry.threshold}`
									: ''}
								{entry.threshold !== undefined && entry.fixedTokens !== undefined ? ' · ' : ''}
								{entry.fixedTokens !== undefined
									? `${t('agentSettings.compactionThresholdsFixedLabel')}: ${entry.fixedTokens}`
									: ''}
							</FieldHint>
						</EntryItem>
					))}
				</EntryList>
			)}
			<AddButton type="button" onClick={openEditor}>
				{t('common.edit')}
			</AddButton>

			<SettingsOverlayDrawer
				open={open}
				title={`${t('agentSettings.compactionThresholdsTitle')} · ${t('common.edit')}`}
				width={680}
				onClose={closeEditor}
			>
				<MatchHint>{t('agentSettings.compactionThresholdsMatchHint')}</MatchHint>
				{validEntries.length === 0 && rows.length === 0 ? (
					<EmptyNote>{t('agentSettings.compactionThresholdsEmpty')}</EmptyNote>
				) : null}
				<EntryList>
					{rows.map((row) => (
						<EntryItem key={row.id} data-testid={`compaction-threshold-row-${row.id}`}>
							<EntryFields>
								{/* info 字段列挂入 ref-settings-field 字段族，间距由样式表收敛 */}
								<FieldCol className="ref-settings-field">
									<FieldLabel>{t('agentSettings.compactionThresholdsMatchLabel')}</FieldLabel>
									<MatchInput
										type="text"
										aria-label={t('agentSettings.compactionThresholdsMatchLabel')}
										placeholder={t('agentSettings.compactionThresholdsMatchPlaceholder')}
										value={row.match}
										onChange={(event) => handleRowChange(row.id, { match: event.target.value })}
									/>
								</FieldCol>
								<FieldCol className="ref-settings-field">
									<FieldLabel>{t('agentSettings.compactionThresholdsThresholdLabel')}</FieldLabel>
									<NumberInput
										type="number"
										min={1}
										aria-label={t('agentSettings.compactionThresholdsThresholdLabel')}
										placeholder="128000"
										value={row.threshold}
										onChange={(event) => handleRowChange(row.id, { threshold: event.target.value })}
									/>
									<FieldHint>{t('agentSettings.compactionThresholdsThresholdHint')}</FieldHint>
								</FieldCol>
								<FieldCol className="ref-settings-field">
									<FieldLabel>{t('agentSettings.compactionThresholdsFixedLabel')}</FieldLabel>
									<NumberInput
										type="number"
										min={1}
										aria-label={t('agentSettings.compactionThresholdsFixedLabel')}
										placeholder="64000"
										value={row.fixedTokens}
										onChange={(event) => handleRowChange(row.id, { fixedTokens: event.target.value })}
									/>
									<FieldHint>{t('agentSettings.compactionThresholdsFixedHint')}</FieldHint>
								</FieldCol>
								<DeleteButton
									type="button"
									aria-label={t('agentSettings.compactionThresholdsRemove')}
									onClick={() => handleRemove(row.id)}
								>
									{t('agentSettings.compactionThresholdsRemove')}
								</DeleteButton>
							</EntryFields>
						</EntryItem>
					))}
				</EntryList>
				<AddButton type="button" onClick={handleAdd}>
					{t('agentSettings.compactionThresholdsAdd')}
				</AddButton>
				<SaveRow>
					<AddButton type="button" disabled={saving} onClick={closeEditor}>
						{t('common.cancel')}
					</AddButton>
					<SaveButton type="button" disabled={saving} onClick={handleSave}>
						{saving ? t('agentSettings.compactionThresholdsSaving') : t('agentSettings.compactionThresholdsSave')}
					</SaveButton>
				</SaveRow>
			</SettingsOverlayDrawer>
		</CardBox>
	);
}
