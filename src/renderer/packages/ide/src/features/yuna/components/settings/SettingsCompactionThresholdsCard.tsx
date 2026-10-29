/**
 * SettingsCompactionThresholdsCard — 按模型压缩阈值覆盖设置卡（技术债 #9）。
 * enabled 开关即时提交；条目行本地暂存、底部「保存」统一提交（非法行剔除 + 数字钳制），
 * 写入 AgentCustomization.compactionModelThresholds，经 agent 域落盘后由主进程按模型匹配消费；
 * 缺省关闭走内置窗口档位表，行为零漂移。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type {
	AgentCompactionModelThresholdEntry,
	AgentCompactionModelThresholdsSettings,
	AgentCustomization,
} from '../../types/agentSettingsTypes';
import {
	AddButton,
	DeleteButton,
	Desc,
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

type Props = {
	/** 当前智能体配置（已合并缺省） */
	value: AgentCustomization;
	/** 配置变更回调 */
	onChange: (next: AgentCustomization) => void;
};

/** 本地行态（数字以字符串暂存输入半态，保存时统一解析钳制） */
type ThresholdRow = {
	/** 行稳定 id（列表 key 与增删定位） */
	id: string;
	/** 模型匹配键输入半态 */
	match: string;
	/** 基础窗口（tokens）输入半态（空串 = 未设置） */
	threshold: string;
	/** 固定触发阈值（tokens）输入半态（空串 = 未设置） */
	fixedTokens: string;
};

/** 保存 loading 时长（覆盖父级 agent 域 500ms debounce 落盘窗口，保证「操作正在执行」可感知） */
const SAVE_FEEDBACK_MS = 600;

/** 新行 id（优先 UUID，与工具权限规则同范式） */
function newRowId(): string {
	return globalThis.crypto?.randomUUID?.() ?? `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 配置条目 → 本地行态（数字字段空串表示未设置） */
function rowFromEntry(entry: AgentCompactionModelThresholdEntry, index: number): ThresholdRow {
	return {
		id: `cmt-init-${index}`,
		match: entry.match,
		threshold: entry.threshold !== undefined ? String(entry.threshold) : '',
		fixedTokens: entry.fixedTokens !== undefined ? String(entry.fixedTokens) : '',
	};
}

/** 解析正整数 token 数（空/非法/非正回落 undefined = 未设置；小数向下取整） */
function parseTokens(raw: string): number | undefined {
	const text = raw.trim();
	if (text.length === 0) {
		return undefined;
	}
	const n = Number(text);
	if (!Number.isFinite(n) || n <= 0) {
		return undefined;
	}
	return Math.floor(n);
}

/** 行 → 合法配置条目（match 非空且两个数字字段至少一个有效；非法行剔除） */
function toEntry(row: ThresholdRow): AgentCompactionModelThresholdEntry | null {
	const match = row.match.trim();
	const threshold = parseTokens(row.threshold);
	const fixedTokens = parseTokens(row.fixedTokens);
	if (match.length === 0 || (threshold === undefined && fixedTokens === undefined)) {
		return null;
	}
	const entry: AgentCompactionModelThresholdEntry = { match };
	if (threshold !== undefined) {
		entry.threshold = threshold;
	}
	if (fixedTokens !== undefined) {
		entry.fixedTokens = fixedTokens;
	}
	return entry;
}

/** 按模型压缩阈值覆盖设置卡组件 */
export function SettingsCompactionThresholdsCard({ value, onChange }: Props) {
	const { t } = useI18n();

	// info 本地行状态：输入过程不落盘（避免半输匹配键/数字触发半态写入），保存统一提交
	const [rows, setRows] = useState<ThresholdRow[]>(() =>
		(value.compactionModelThresholds?.entries ?? []).map(rowFromEntry),
	);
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

	/** 行派生的合法条目（空态提示与保存载荷同源） */
	const validEntries = useMemo(
		() => rows.map(toEntry).filter((e): e is AgentCompactionModelThresholdEntry => e !== null),
		[rows],
	);

	/** 切换覆盖开关（离散动作即时提交，条目载荷沿用已保存值不触碰本地行态） */
	const handleToggle = useCallback(() => {
		const section: AgentCompactionModelThresholdsSettings = {
			...(value.compactionModelThresholds ?? {}),
			enabled: !enabled,
		};
		onChange({ ...value, compactionModelThresholds: section });
	}, [value, enabled, onChange]);

	/** 新增空行 */
	const handleAdd = useCallback(() => {
		setRows((prev) => [...prev, { id: newRowId(), match: '', threshold: '', fixedTokens: '' }]);
	}, []);

	/** 行字段变更（仅本地态） */
	const handleRowChange = useCallback((id: string, patchRow: Partial<Omit<ThresholdRow, 'id'>>) => {
		setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patchRow } : r)));
	}, []);

	/** 删除行（仅本地态，随保存统一落盘） */
	const handleRemove = useCallback((id: string) => {
		setRows((prev) => prev.filter((r) => r.id !== id));
	}, []);

	/** 保存：合法条目整表提交（空数组=清空覆盖），loading 覆盖落盘反馈窗口 */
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
		saveTimerRef.current = setTimeout(() => setSaving(false), SAVE_FEEDBACK_MS);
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
			{validEntries.length === 0 && rows.length === 0 ? (
				<EmptyNote data-testid="compaction-thresholds-empty">
					{t('agentSettings.compactionThresholdsEmpty')}
				</EmptyNote>
			) : null}
			<EntryList>
				{rows.map((row) => (
					<EntryItem key={row.id} data-testid={`compaction-threshold-row-${row.id}`}>
						<EntryFields>
							<FieldCol>
								<FieldLabel>{t('agentSettings.compactionThresholdsMatchLabel')}</FieldLabel>
								<MatchInput
									type="text"
									aria-label={t('agentSettings.compactionThresholdsMatchLabel')}
									placeholder={t('agentSettings.compactionThresholdsMatchPlaceholder')}
									value={row.match}
									onChange={(e) => handleRowChange(row.id, { match: e.target.value })}
								/>
							</FieldCol>
							<FieldCol>
								<FieldLabel>{t('agentSettings.compactionThresholdsThresholdLabel')}</FieldLabel>
								<NumberInput
									type="number"
									min={1}
									aria-label={t('agentSettings.compactionThresholdsThresholdLabel')}
									placeholder="128000"
									value={row.threshold}
									onChange={(e) => handleRowChange(row.id, { threshold: e.target.value })}
								/>
								<FieldHint>{t('agentSettings.compactionThresholdsThresholdHint')}</FieldHint>
							</FieldCol>
							<FieldCol>
								<FieldLabel>{t('agentSettings.compactionThresholdsFixedLabel')}</FieldLabel>
								<NumberInput
									type="number"
									min={1}
									aria-label={t('agentSettings.compactionThresholdsFixedLabel')}
									placeholder="64000"
									value={row.fixedTokens}
									onChange={(e) => handleRowChange(row.id, { fixedTokens: e.target.value })}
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
				<SaveButton type="button" disabled={saving} onClick={handleSave}>
					{saving ? t('agentSettings.compactionThresholdsSaving') : t('agentSettings.compactionThresholdsSave')}
				</SaveButton>
			</SaveRow>
		</CardBox>
	);
}
