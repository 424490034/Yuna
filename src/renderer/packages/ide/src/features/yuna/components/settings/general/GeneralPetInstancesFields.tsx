/**
 * 「桌宠」多实例管理字段组：实例增删与每只的尺寸 / 展示面 / 四项开关 / 贴角。
 *
 * 实例列表整体写回 settings.pets（主进程按数组归一化，删除即从数组移除）；
 * 首个实例不可删除，避免桌宠全部消失。素材包根（packRoot）为目录名，按 pack 列表选择。
 */

import { useCallback } from 'react';
import type { ChangeEvent } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type {
	PetDisplayCorner,
	PetDisplayMode,
	PetInstanceConfig,
} from '../../../../../../../../../main/utils/petDesktop/petSettingsSchema';
import { useI18n } from '../../../i18n';
import {
	PetBlock,
	PetBlockTitle,
	PetBlockDesc,
	ToggleRow,
	ToggleTextCol,
	ToggleLabel,
	FieldHint,
	SliderRow,
	NumberInput,
	ActionsRow,
	PriceDeleteButton,
	PriceAddButton,
	SelectInput,
} from './generalPetSection.styles';

/** 展示面选项（值与 PetDisplayMode 一一对应） */
const DISPLAY_MODES: PetDisplayMode[] = ['both', 'desktop', 'web', 'none'];
/** 贴角选项 */
const CORNERS: PetDisplayCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
/** 实例碎碎念周期区间（分钟；留空表示沿用全局默认） */
const WHISPER_MINUTES_MIN = 5;
const WHISPER_MINUTES_MAX = 120;

/** 每实例开关字段（键 → 文案键） */
const INSTANCE_TOGGLES = [
	{ key: 'balanceEnabled', labelKey: 'settings.general.petInstanceBalance' },
	{ key: 'whisperEnabled', labelKey: 'settings.general.petInstanceWhisper' },
	{ key: 'workStatusEnabled', labelKey: 'settings.general.petInstanceWorkStatus' },
	{ key: 'fixedEnabled', labelKey: 'settings.general.petInstanceFixed' },
] as const;

/** 多实例管理字段组入参 */
export interface GeneralPetInstancesFieldsProps {
	/** 当前设置快照（容器已保证非空） */
	settings: PetSettings;
	/** 是否存在在途保存请求 */
	saving: boolean;
	/** 字段补丁持久化（容器下发） */
	persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
	/** 可用素材包根目录名清单（挂载时由容器读取） */
	packRoots: string[];
}

/** 新建实例默认值（id 用时间戳后缀避免重名） */
const createInstance = (index: number): PetInstanceConfig => ({
	id: `pet-${Date.now().toString(36)}-${index}`,
	name: `宠物 ${index + 1}`,
	packRoot: 'main',
	size: 260,
	balanceEnabled: true,
	whisperEnabled: true,
	workStatusEnabled: true,
	fixedEnabled: true,
	display: 'both',
	position: { corner: 'top-right', marginX: 24, marginY: 100 },
});

/**
 * 「桌宠」多实例管理字段组
 */
export function GeneralPetInstancesFields({
	settings,
	saving,
	persistField,
	packRoots,
}: GeneralPetInstancesFieldsProps) {
	const { t } = useI18n();
	const pets = settings.pets;

	/** 单实例字段补丁（写回整个数组） */
	const patchInstance = useCallback(
		(index: number, patch: Partial<PetInstanceConfig>, fieldKey: string) => {
			/** 新数组（仅替换目标项） */
			const next = pets.map((item, i) => (i === index ? { ...item, ...patch } : item));
			persistField({ pets: next }, fieldKey);
		},
		[pets, persistField],
	);

	/** 新增实例 */
	const handleAdd = useCallback(() => {
		persistField({ pets: [...pets, createInstance(pets.length)] }, 'pets.add');
	}, [pets, persistField]);

	/** 删除实例（保留首只） */
	const handleRemove = useCallback(
		(index: number) => {
			if (pets.length <= 1) {
				return;
			}
			persistField({ pets: pets.filter((_item, i) => i !== index) }, 'pets.remove');
		},
		[pets, persistField],
	);

	/** 尺寸变更（40-400 夹取） */
	const handleSizeChange = useCallback(
		(index: number) => (event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const size = Math.min(400, Math.max(40, Math.round(raw)));
			patchInstance(index, { size }, `pets.${index}.size`);
		},
		[patchInstance],
	);

	/** 展示面变更 */
	const handleDisplayChange = useCallback(
		(index: number) => (event: ChangeEvent<HTMLSelectElement>) => {
			patchInstance(index, { display: event.target.value as PetDisplayMode }, `pets.${index}.display`);
		},
		[patchInstance],
	);

	/** 贴角变更 */
	const handleCornerChange = useCallback(
		(index: number) => (event: ChangeEvent<HTMLSelectElement>) => {
			/** 当前实例位置 */
			const current = pets[index]?.position ?? { corner: 'top-right' as PetDisplayCorner, marginX: 24, marginY: 100 };
			/** 自定义位置占位项不触发写回 */
			if (event.target.value === 'custom') {
				return;
			}
			patchInstance(
				index,
				{
					// info 选择贴角即放弃用户拖拽坐标，避免旧 screenX/screenY 覆盖新角落
					position: {
						corner: event.target.value as PetDisplayCorner,
						marginX: current.marginX,
						marginY: current.marginY,
					},
				},
				`pets.${index}.position`,
			);
		},
		[pets, patchInstance],
	);

	/** 素材包变更 */
	const handlePackChange = useCallback(
		(index: number) => (event: ChangeEvent<HTMLSelectElement>) => {
			patchInstance(index, { packRoot: event.target.value }, `pets.${index}.packRoot`);
		},
		[patchInstance],
	);

	/** 实例碎碎念周期变更（留空清除覆盖，回落全局周期） */
	const handleWhisperIntervalChange = useCallback(
		(index: number) => (event: ChangeEvent<HTMLInputElement>) => {
			/** 原始输入（空串表示清除覆盖） */
			const raw = event.target.value.trim();
			if (raw === '') {
				patchInstance(index, { whisperIntervalSec: undefined }, `pets.${index}.whisperIntervalSec`);
				return;
			}
			const minutes = Number(raw);
			if (!Number.isFinite(minutes)) {
				return;
			}
			const clamped = Math.min(WHISPER_MINUTES_MAX, Math.max(WHISPER_MINUTES_MIN, Math.round(minutes)));
			patchInstance(
				index,
				{ whisperIntervalSec: clamped * 60 },
				`pets.${index}.whisperIntervalSec`,
			);
		},
		[patchInstance],
	);

	return (
		<PetBlock>
			<PetBlockTitle>{t('settings.general.petInstancesGroup')}</PetBlockTitle>
			<PetBlockDesc>{t('settings.general.petInstancesGroupDesc')}</PetBlockDesc>

			{pets.map((pet, index) => (
				<PetBlock key={pet.id}>
					<SliderRow>
						<ToggleLabel>{pet.name || pet.id}</ToggleLabel>
						<ActionsRow>
							<NumberInput
								type="number"
								min={40}
								max={400}
								step={10}
								value={pet.size}
								aria-label={t('settings.general.petInstanceSize')}
								disabled={saving}
								onChange={handleSizeChange(index)}
							/>
							<PriceDeleteButton
								type="button"
								disabled={saving || pets.length <= 1}
								onClick={() => handleRemove(index)}
								aria-label={t('settings.general.petInstanceRemove')}
							>
								{t('settings.general.petInstanceRemove')}
							</PriceDeleteButton>
						</ActionsRow>
					</SliderRow>

					<SliderRow>
						<ToggleLabel>{t('settings.general.petInstanceDisplay')}</ToggleLabel>
						<SelectInput
							value={pet.display}
							disabled={saving}
							aria-label={t('settings.general.petInstanceDisplay')}
							onChange={handleDisplayChange(index)}
						>
							{DISPLAY_MODES.map((mode) => (
								<option key={mode} value={mode}>
									{t(`settings.general.petDisplay.${mode}`)}
								</option>
							))}
						</SelectInput>
					</SliderRow>

					<SliderRow>
						<ToggleLabel>{t('settings.general.petInstanceCorner')}</ToggleLabel>
						<SelectInput
							value={
								Number.isFinite(pet.position.screenX) && Number.isFinite(pet.position.screenY)
									? 'custom'
									: pet.position.corner
							}
							disabled={saving}
							aria-label={t('settings.general.petInstanceCorner')}
							onChange={handleCornerChange(index)}
						>
							{Number.isFinite(pet.position.screenX) && Number.isFinite(pet.position.screenY) && (
								<option value="custom">{t('settings.general.petInstanceCornerCustom')}</option>
							)}
							{CORNERS.map((corner) => (
								<option key={corner} value={corner}>
									{t(`settings.general.petCorner.${corner}`)}
								</option>
							))}
						</SelectInput>
					</SliderRow>

					<SliderRow>
						<ToggleLabel>{t('settings.general.petInstancePack')}</ToggleLabel>
						<SelectInput
							value={pet.packRoot}
							disabled={saving}
							aria-label={t('settings.general.petInstancePack')}
							onChange={handlePackChange(index)}
						>
							{(packRoots.length > 0 ? packRoots : ['main']).map((root) => (
								<option key={root} value={root}>
									{root}
								</option>
							))}
						</SelectInput>
					</SliderRow>

					<SliderRow>
						<ToggleLabel>{t('settings.general.petInstanceWhisperInterval')}</ToggleLabel>
						<NumberInput
							type="number"
							min={WHISPER_MINUTES_MIN}
							max={WHISPER_MINUTES_MAX}
							step={1}
							// info 留空表示沿用全局默认周期
							value={pet.whisperIntervalSec ? Math.round(pet.whisperIntervalSec / 60) : ''}
							aria-label={t('settings.general.petInstanceWhisperInterval')}
							disabled={saving || pet.whisperEnabled === false}
							onChange={handleWhisperIntervalChange(index)}
						/>
					</SliderRow>

					{INSTANCE_TOGGLES.map((field) => (
						<ToggleRow key={field.key}>
							<ToggleTextCol>
								<ToggleLabel>{t(field.labelKey)}</ToggleLabel>
							</ToggleTextCol>
							<button
								type="button"
								className={`ref-settings-toggle ${pet[field.key] ? 'is-on' : ''}`}
								role="switch"
								aria-checked={pet[field.key]}
								aria-label={t(field.labelKey)}
								disabled={saving}
								onClick={() =>
									patchInstance(index, { [field.key]: !pet[field.key] }, `pets.${index}.${field.key}`)
								}
							>
								<span className="ref-settings-toggle-knob" />
							</button>
						</ToggleRow>
					))}
				</PetBlock>
			))}

			<ActionsRow>
				<PriceAddButton type="button" disabled={saving} onClick={handleAdd}>
					{t('settings.general.petInstanceAdd')}
				</PriceAddButton>
			</ActionsRow>
			<FieldHint>{t('settings.general.petInstancesHint')}</FieldHint>
		</PetBlock>
	);
}
