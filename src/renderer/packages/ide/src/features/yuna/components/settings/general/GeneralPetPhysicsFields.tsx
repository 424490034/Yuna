/**
 * 「桌宠」物理参数字段组：重力 / 反弹 / 地面摩擦 / 抛掷力度与三个物理行为开关。
 *
 * 数值改动即改即存（服务端已做区间夹取）；开关直接写布尔字段。
 * 物理常量语义与渲染层 physics/constants 一致，滑杆仅改变用户可调区间内的取值。
 */

import { useCallback } from 'react';
import type { ChangeEvent } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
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
} from './generalPetSection.styles';

/** 物理参数数值字段定义（键 → 区间与步长） */
const NUMERIC_FIELDS = [
	{ key: 'gravity', min: 0, max: 5000, step: 50 },
	{ key: 'restitution', min: 0, max: 1, step: 0.02 },
	{ key: 'groundFriction', min: 0, max: 100, step: 0.1 },
	{ key: 'throwPower', min: 0, max: 10, step: 0.1 },
] as const;

/** 物理行为开关字段定义（键 → 文案键） */
const BOOLEAN_FIELDS = [
	{ key: 'ceilingBounce', labelKey: 'settings.general.petPhysicsCeiling' },
	{ key: 'petCollision', labelKey: 'settings.general.petPhysicsCollision' },
	{ key: 'dragSpring', labelKey: 'settings.general.petPhysicsDragSpring' },
] as const;

/** 物理参数字段组入参 */
export interface GeneralPetPhysicsFieldsProps {
	/** 当前设置快照（容器已保证非空） */
	settings: PetSettings;
	/** 是否存在在途保存请求 */
	saving: boolean;
	/** 字段补丁持久化（容器下发） */
	persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
}

/**
 * 「桌宠」物理参数字段组
 */
export function GeneralPetPhysicsFields({ settings, saving, persistField }: GeneralPetPhysicsFieldsProps) {
	const { t } = useI18n();
	const physics = settings.physics;

	/** 数值字段变更（按定义区间夹取后落盘） */
	const handleNumberChange = useCallback(
		(key: (typeof NUMERIC_FIELDS)[number]['key']) =>
			(event: ChangeEvent<HTMLInputElement>) => {
				const raw = Number(event.target.value);
				if (!Number.isFinite(raw)) {
					return;
				}
				/** 字段定义（区间与步长） */
				const field = NUMERIC_FIELDS.find((item) => item.key === key);
				if (!field) {
					return;
				}
				const value = Math.min(field.max, Math.max(field.min, raw));
				persistField({ physics: { ...physics, [key]: value } }, `physics.${key}`);
			},
		[physics, persistField],
	);

	/** 布尔开关变更 */
	const handleToggle = useCallback(
		(key: (typeof BOOLEAN_FIELDS)[number]['key']) => () => {
			persistField({ physics: { ...physics, [key]: !physics[key] } }, `physics.${key}`);
		},
		[physics, persistField],
	);

	return (
		<PetBlock>
			<PetBlockTitle>{t('settings.general.petPhysicsGroup')}</PetBlockTitle>
			<PetBlockDesc>{t('settings.general.petPhysicsGroupDesc')}</PetBlockDesc>
			{NUMERIC_FIELDS.map((field) => (
				<SliderRow key={field.key}>
					<ToggleLabel>{t(`settings.general.petPhysics.${field.key}`)}</ToggleLabel>
					<NumberInput
						type="number"
						min={field.min}
						max={field.max}
						step={field.step}
						value={physics[field.key]}
						aria-label={t(`settings.general.petPhysics.${field.key}`)}
						disabled={saving}
						onChange={handleNumberChange(field.key)}
					/>
				</SliderRow>
			))}
			{BOOLEAN_FIELDS.map((field) => (
				<ToggleRow key={field.key}>
					<ToggleTextCol>
						<ToggleLabel>{t(field.labelKey)}</ToggleLabel>
						<FieldHint>{t(`${field.labelKey}Hint`)}</FieldHint>
					</ToggleTextCol>
					<button
						type="button"
						className={`ref-settings-toggle ${physics[field.key] ? 'is-on' : ''}`}
						role="switch"
						aria-checked={physics[field.key]}
						aria-label={t(field.labelKey)}
						disabled={saving}
						onClick={handleToggle(field.key)}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</ToggleRow>
			))}
		</PetBlock>
	);
}
