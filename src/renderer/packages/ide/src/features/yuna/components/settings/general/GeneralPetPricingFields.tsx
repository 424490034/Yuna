/**
 * 「桌宠」模型价目编辑组（费用计算数据源：modelId → 三桶单价，元/百万 token）。
 */

import { Fragment, useCallback, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { PeakHoursSpec, PetModelPrice, PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useI18n } from '../../../i18n';
import { GroupTitle, FieldHint, NumberInput, ActionsRow } from './generalPetSection.styles';
import {
	PriceRow,
	PriceModelIdInput,
	PriceCol,
	PriceDeleteButton,
	PriceAddButton,
	PeakOverrideToggle,
	PeakOverrideBox,
	PeakHourInput,
	PeakDash,
	PeakHoursRowInline,
	DateTagRemove,
	PeakModeRow,
	PeakModeOption,
} from './generalPetSection.styles';

/** 价目编辑组入参 */
export interface GeneralPetPricingFieldsProps {
	/** 当前设置快照（容器已保证非空） */
	settings: PetSettings;
	/** 是否存在在途保存请求 */
	saving: boolean;
	/** 字段补丁持久化（容器下发） */
	persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
}

/** 非负数值解析（非法回 0） */
const toPrice = (raw: string): number => {
	const n = Number(raw);
	return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** 「桌宠」模型价目编辑组 */
export function GeneralPetPricingFields({ settings, saving, persistField }: GeneralPetPricingFieldsProps) {
	const { t } = useI18n();
	/** 峰谷覆盖展开中的模型 id 集合 */
	const [peakOverrideOpen, setPeakOverrideOpen] = useState<Set<string>>(new Set());

	/** 切换某模型峰谷覆盖展开态 */
	const togglePeakOverride = useCallback((modelId: string) => {
		setPeakOverrideOpen((prev) => {
			const next = new Set(prev);
			if (next.has(modelId)) {
				next.delete(modelId);
			} else {
				next.add(modelId);
			}
			return next;
		});
	}, []);

	/** 更新某模型峰谷可选字段（undefined=清除覆盖回退全局） */
	const updatePeakField = useCallback(
		(modelId: string, patch: Partial<PetModelPrice>) => {
			persistField(
				{
					pricing: settings.pricing.map((p) =>
						p.modelId === modelId ? { ...p, ...patch } : p,
					),
				},
				'pricing',
			);
		},
		[settings.pricing, persistField],
	);

	/** 更新某模型独立时段 */
	const updatePeakHours = useCallback(
		(modelId: string, spec: PeakHoursSpec) => {
			updatePeakField(modelId, { peakHours: spec });
		},
		[updatePeakField],
	);

	/** 新条目表单（modelId + 三桶） */
	const [draft, setDraft] = useState<PetModelPrice>({
		modelId: '',
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
	});

	/** 草稿字段更新 */
	const updateDraft = useCallback((patch: Partial<PetModelPrice>) => {
		setDraft((prev) => ({ ...prev, ...patch }));
	}, []);

	/** 添加条目（modelId 非空且不重复才允许） */
	const addEntry = useCallback(() => {
		const modelId = draft.modelId.trim();
		if (!modelId) {
			return;
		}
		const exists = settings.pricing.some((p) => p.modelId === modelId);
		if (exists) {
			return;
		}
		persistField(
			{ pricing: [...settings.pricing, { ...draft, modelId }] },
			'pricing',
		);
		setDraft({ modelId: '', input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
	}, [draft, settings.pricing, persistField]);

	/** 删除条目 */
	const removeEntry = useCallback(
		(modelId: string) => {
			persistField(
				{ pricing: settings.pricing.filter((p) => p.modelId !== modelId) },
				'pricing',
			);
		},
		[settings.pricing, persistField],
	);

	/** 修改既有条目单价 */
	const updateEntry = useCallback(
		(modelId: string, patch: Partial<PetModelPrice>) => {
			persistField(
				{
					pricing: settings.pricing.map((p) =>
						p.modelId === modelId ? { ...p, ...patch } : p,
					),
				},
				'pricing',
			);
		},
		[settings.pricing, persistField],
	);

	/** 草稿 modelId 输入 */
	const onDraftModelIdChange = useCallback(
		(e: ChangeEvent<HTMLInputElement>) => updateDraft({ modelId: e.target.value }),
		[updateDraft],
	);

	/** 草稿数值输入构造器 */
	const makeDraftNumberChange = useCallback(
		(key: 'input' | 'output' | 'cacheRead' | 'cacheWrite') =>
			(e: ChangeEvent<HTMLInputElement>) => updateDraft({ [key]: toPrice(e.target.value) }),
		[updateDraft],
	);

	/** 既有条目数值输入构造器 */
	const makeEntryNumberChange = useCallback(
		(key: 'input' | 'output' | 'cacheRead' | 'cacheWrite', modelId: string) =>
			(e: ChangeEvent<HTMLInputElement>) => updateEntry(modelId, { [key]: toPrice(e.target.value) }),
		[updateEntry],
	);

	return (
		<>
			<GroupTitle>{t('settings.general.pet.pricing.title')}</GroupTitle>
			<FieldHint>{t('settings.general.pet.pricing.hint')}</FieldHint>
			{settings.pricing.map((entry) => (
				<Fragment key={entry.modelId}>
				<PriceRow key={entry.modelId}>
					<PriceModelIdInput value={entry.modelId} readOnly aria-label={t('settings.general.pet.pricing.model')} />
					<PriceCol>
						<span>{t('settings.general.pet.pricing.input')}</span>
						<NumberInput
							value={entry.input}
							onChange={makeEntryNumberChange('input', entry.modelId)}
							disabled={saving}
						/>
					</PriceCol>
					<PriceCol>
						<span>{t('settings.general.pet.pricing.output')}</span>
						<NumberInput
							value={entry.output}
							onChange={makeEntryNumberChange('output', entry.modelId)}
							disabled={saving}
						/>
					</PriceCol>
					<PriceCol>
						<span>{t('settings.general.pet.pricing.cacheRead')}</span>
						<NumberInput
							value={entry.cacheRead}
							onChange={makeEntryNumberChange('cacheRead', entry.modelId)}
							disabled={saving}
						/>
					</PriceCol>
					<PriceCol>
						<span>{t('settings.general.pet.pricing.cacheWrite')}</span>
						<NumberInput
							value={entry.cacheWrite}
							onChange={makeEntryNumberChange('cacheWrite', entry.modelId)}
							disabled={saving}
						/>
					</PriceCol>
					<PeakOverrideToggle
						onClick={() => togglePeakOverride(entry.modelId)}
						disabled={saving}
						title={t('settings.general.pet.pricing.peakOverride')}
					>
						峰谷
					</PeakOverrideToggle>
					<PriceDeleteButton onClick={() => removeEntry(entry.modelId)} disabled={saving}>
						{t('settings.general.pet.pricing.delete')}
					</PriceDeleteButton>
				</PriceRow>
				{peakOverrideOpen.has(entry.modelId) && (
					<PeakOverrideBox>
						<PriceCol>
							<span>{t('settings.general.pet.pricing.peakMode')}</span>
							<PeakModeRow>
								{(['off', 'multiplier', 'explicit'] as const).map((mode) => (
									<PeakModeOption
										key={mode}
										$active={entry.peakMode === mode}
										onClick={() => updatePeakField(entry.modelId, { peakMode: mode })}
									>
										{t(`settings.general.pet.peak.mode.${mode}`)}
									</PeakModeOption>
								))}
							</PeakModeRow>
						</PriceCol>
						<PriceCol>
							<span>{t('settings.general.pet.pricing.peakInput')}</span>
							<NumberInput
								value={entry.peakInput ?? ''}
								onChange={(e) => updatePeakField(entry.modelId, { peakInput: toPrice(e.target.value) })}
								disabled={saving}
							/>
						</PriceCol>
						<PriceCol>
							<span>{t('settings.general.pet.pricing.peakOutput')}</span>
							<NumberInput
								value={entry.peakOutput ?? ''}
								onChange={(e) => updatePeakField(entry.modelId, { peakOutput: toPrice(e.target.value) })}
								disabled={saving}
							/>
						</PriceCol>
						<PriceCol>
							<span>{t('settings.general.pet.pricing.peakCacheRead')}</span>
							<NumberInput
								value={entry.peakCacheRead ?? ''}
								onChange={(e) => updatePeakField(entry.modelId, { peakCacheRead: toPrice(e.target.value) })}
								disabled={saving}
							/>
						</PriceCol>
						<PriceCol>
							<span>{t('settings.general.pet.pricing.peakCacheWrite')}</span>
							<NumberInput
								value={entry.peakCacheWrite ?? ''}
								onChange={(e) => updatePeakField(entry.modelId, { peakCacheWrite: toPrice(e.target.value) })}
								disabled={saving}
							/>
						</PriceCol>
						<PriceCol>
							<span>{t('settings.general.pet.pricing.peakMultiplier')}</span>
							<NumberInput
								value={entry.peakMultiplier ?? ''}
								onChange={(e) => {
									const raw = toPrice(e.target.value);
									updatePeakField(entry.modelId, { peakMultiplier: raw > 0 ? raw : undefined });
								}}
								disabled={saving}
							/>
						</PriceCol>
						{(entry.peakHours ?? []).map((seg, segIndex) => (
							<PeakHoursRowInline key={segIndex}>
								<PeakHourInput
									value={seg.start}
									onChange={(e) => {
										const next = (entry.peakHours ?? []).map((s, i) =>
											i === segIndex ? { ...s, start: toPrice(e.target.value) } : s,
										);
										updatePeakHours(entry.modelId, next.filter((s) => s.end > s.start));
									}}
									disabled={saving}
								/>
								<PeakDash>–</PeakDash>
								<PeakHourInput
									value={seg.end}
									onChange={(e) => {
										const next = (entry.peakHours ?? []).map((s, i) =>
											i === segIndex ? { ...s, end: toPrice(e.target.value) } : s,
										);
										updatePeakHours(entry.modelId, next.filter((s) => s.end > s.start));
									}}
									disabled={saving}
								/>
								<DateTagRemove
									onClick={() =>
										updatePeakHours(
											entry.modelId,
											(entry.peakHours ?? []).filter((_, i) => i !== segIndex),
										)
									}
									disabled={saving}
									title={t('settings.general.pet.pricing.delete')}
								>
									×
								</DateTagRemove>
							</PeakHoursRowInline>
						))}
						<PriceAddButton
							onClick={() =>
								updatePeakHours(entry.modelId, [
									...(entry.peakHours ?? []),
									{ start: 9, end: 12 },
								])
							}
							disabled={saving}
						>
							{t('settings.general.pet.peak.addSegment')}
						</PriceAddButton>
					</PeakOverrideBox>
				)}
				</Fragment>
			))}
			<ActionsRow>
				<PriceModelIdInput
					value={draft.modelId}
					onChange={onDraftModelIdChange}
					placeholder={t('settings.general.pet.pricing.modelPlaceholder')}
					aria-label={t('settings.general.pet.pricing.model')}
				/>
				<PriceCol>
					<span>{t('settings.general.pet.pricing.input')}</span>
					<NumberInput value={draft.input} onChange={makeDraftNumberChange('input')} />
				</PriceCol>
				<PriceCol>
					<span>{t('settings.general.pet.pricing.output')}</span>
					<NumberInput value={draft.output} onChange={makeDraftNumberChange('output')} />
				</PriceCol>
				<PriceCol>
					<span>{t('settings.general.pet.pricing.cacheRead')}</span>
					<NumberInput value={draft.cacheRead} onChange={makeDraftNumberChange('cacheRead')} />
				</PriceCol>
				<PriceCol>
					<span>{t('settings.general.pet.pricing.cacheWrite')}</span>
					<NumberInput value={draft.cacheWrite} onChange={makeDraftNumberChange('cacheWrite')} />
				</PriceCol>
				<PriceAddButton onClick={addEntry} disabled={saving || !draft.modelId.trim()}>
					{t('settings.general.pet.pricing.add')}
				</PriceAddButton>
			</ActionsRow>
		</>
	);
}
