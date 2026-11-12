/**
 * 「桌宠」气泡 / 提醒 / 外观 / 行为字段组。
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
	ActionsRow,
	NumberInput,
} from './generalPetSection.styles';

/** 提醒/外观/行为字段组入参 */
export interface GeneralPetBehaviorFieldsProps {
	/** 当前设置快照（容器已保证非空） */
	settings: PetSettings;
	/** 是否存在在途保存请求 */
	saving: boolean;
	/** 布尔字段切换处理器（容器下发） */
	makeToggleHandler: (key: keyof PetSettings) => () => void;
	/** 字段补丁持久化（容器下发） */
	persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
}

/**
 * 「桌宠」气泡 / 提醒 / 外观 / 行为字段组
 */
export function GeneralPetBehaviorFields({ settings, saving, makeToggleHandler, persistField }: GeneralPetBehaviorFieldsProps) {
	const { t } = useI18n();

	/** 番茄钟间隔变更（1-120 clamp 后落盘） */
	const handlePomodoroMinutesChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const minutes = Math.min(120, Math.max(1, Math.round(raw)));
			persistField({ pomodoroMinutes: minutes }, 'pomodoroMinutes');
		},
		[persistField],
	);

	/** 深夜关怀间隔变更（5-60 clamp 后落盘） */
	const handleNightCareMinutesChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const minutes = Math.min(60, Math.max(5, Math.round(raw)));
			persistField({ nightCareMinutes: minutes }, 'nightCareMinutes');
		},
		[persistField],
	);

	/** 尺寸变更（40-400 clamp 后落盘） */
	const handleSizeChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const size = Math.min(400, Math.max(40, Math.round(raw)));
			persistField({ size }, 'size');
		},
		[persistField],
	);

	/** 渲染开关行（标题 + 提示 + 开关） */
	const renderToggle = useCallback(
		(key: keyof PetSettings, labelKey: string, hintKey: string) => (
			<ToggleRow>
				<ToggleTextCol>
					<ToggleLabel>{t(labelKey)}</ToggleLabel>
					<FieldHint>{t(hintKey)}</FieldHint>
				</ToggleTextCol>
				<button
					type="button"
					className={`ref-settings-toggle ${settings[key] === true ? 'is-on' : ''}`}
					role="switch"
					aria-checked={settings[key] === true}
					aria-label={t(labelKey)}
					disabled={saving}
					onClick={makeToggleHandler(key)}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</ToggleRow>
		),
		[settings, saving, makeToggleHandler, t],
	);

	return (
		<>
			<PetBlock>
				<PetBlockTitle>{t('settings.general.petBubbleGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petBubbleGroupDesc')}</PetBlockDesc>
				{renderToggle('workOutputBubble', 'settings.general.petWorkOutputBubble', 'settings.general.petWorkOutputBubbleHint')}
				{renderToggle('subagentBubble', 'settings.general.petSubagentBubble', 'settings.general.petSubagentBubbleHint')}
				{renderToggle('bubbleNotice', 'settings.general.petBubbleNotice', 'settings.general.petBubbleNoticeHint')}
			</PetBlock>

			<PetBlock>
				<PetBlockTitle>{t('settings.general.petDownloadNoticeGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petDownloadNoticeGroupDesc')}</PetBlockDesc>
				{renderToggle('downloadNotice', 'settings.general.petDownloadNotice', 'settings.general.petDownloadNoticeHint')}
			</PetBlock>

			<PetBlock>
				<PetBlockTitle>{t('settings.general.petReminderGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petReminderGroupDesc')}</PetBlockDesc>
			<ToggleRow>
				<ToggleTextCol>
					<ToggleLabel>{t('settings.general.petPomodoro')}</ToggleLabel>
					<FieldHint>{t('settings.general.petPomodoroHint')}</FieldHint>
				</ToggleTextCol>
				<ActionsRow>
					<NumberInput
						type="number"
						min={1}
						max={120}
						step={1}
						value={settings.pomodoroMinutes}
						aria-label={t('settings.general.petPomodoroMinutes')}
						disabled={saving || !settings.pomodoroEnabled}
						onChange={handlePomodoroMinutesChange}
					/>
					<button
						type="button"
						className={`ref-settings-toggle ${settings.pomodoroEnabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={settings.pomodoroEnabled}
						aria-label={t('settings.general.petPomodoro')}
						disabled={saving}
						onClick={makeToggleHandler('pomodoroEnabled')}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</ActionsRow>
			</ToggleRow>
			<ToggleRow>
				<ToggleTextCol>
					<ToggleLabel>{t('settings.general.petNightCare')}</ToggleLabel>
					<FieldHint>{t('settings.general.petNightCareHint')}</FieldHint>
				</ToggleTextCol>
				<ActionsRow>
					<NumberInput
						type="number"
						min={5}
						max={60}
						step={1}
						value={settings.nightCareMinutes}
						aria-label={t('settings.general.petNightCareMinutes')}
						disabled={saving || !settings.nightCareEnabled}
						onChange={handleNightCareMinutesChange}
					/>
					<button
						type="button"
						className={`ref-settings-toggle ${settings.nightCareEnabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={settings.nightCareEnabled}
						aria-label={t('settings.general.petNightCare')}
						disabled={saving}
						onClick={makeToggleHandler('nightCareEnabled')}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</ActionsRow>
			</ToggleRow>
			{renderToggle('theaterEnabled', 'settings.general.petTheater', 'settings.general.petTheaterHint')}
			</PetBlock>

			<PetBlock>
				<PetBlockTitle>{t('settings.general.petAppearanceGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petAppearanceGroupDesc')}</PetBlockDesc>
			<SliderRow>
				<ToggleLabel>{t('settings.general.petSize')}</ToggleLabel>
				<NumberInput
					type="number"
					min={40}
					max={400}
					step={10}
					value={settings.size}
					aria-label={t('settings.general.petSize')}
					disabled={saving}
					onChange={handleSizeChange}
				/>
			</SliderRow>

			{renderToggle('clickToIde', 'settings.general.petClickToIde', 'settings.general.petClickToIdeHint')}
			{renderToggle('launchWithIde', 'settings.general.petLaunchWithIde', 'settings.general.petLaunchWithIdeHint')}
			</PetBlock>
		</>
	);
}
