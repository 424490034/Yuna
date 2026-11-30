/**
 * 「桌宠」节奏与通知字段组：碎碎念周期 / 梦话周期 / 界面字号 / 系统通知开关。
 *
 * 周期单位为分钟（设置存秒，读写时换算）；字号为 px；通知两个开关互为补充：
 * notificationsEnabled 为总开关，notifyWhenFocused 控制窗口聚焦时是否也发通知。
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

/** 碎碎念周期区间（分钟） */
const WHISPER_MIN = 5;
const WHISPER_MAX = 120;
/** 梦话周期区间（分钟） */
const SLEEP_TALK_MIN = 1;
const SLEEP_TALK_MAX = 60;
/** 界面字号区间（px） */
const FONT_MIN = 10;
const FONT_MAX = 20;

/** 节奏与通知字段组入参 */
export interface GeneralPetRhythmFieldsProps {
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
 * 「桌宠」节奏与通知字段组
 */
export function GeneralPetRhythmFields({
	settings,
	saving,
	makeToggleHandler,
	persistField,
}: GeneralPetRhythmFieldsProps) {
	const { t } = useI18n();
	const events = settings.eventsRefreshSec;

	/** 碎碎念周期变更（分钟 → 秒落盘） */
	const handleWhisperMinutesChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const minutes = Math.min(WHISPER_MAX, Math.max(WHISPER_MIN, Math.round(raw)));
			persistField(
				{ eventsRefreshSec: { ...events, whisper: minutes * 60 } },
				'eventsRefreshSec.whisper',
			);
		},
		[events, persistField],
	);

	/** 梦话周期变更（分钟 → 秒落盘） */
	const handleSleepTalkMinutesChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const minutes = Math.min(SLEEP_TALK_MAX, Math.max(SLEEP_TALK_MIN, Math.round(raw)));
			persistField(
				{ eventsRefreshSec: { ...events, sleepTalk: minutes * 60 } },
				'eventsRefreshSec.sleepTalk',
			);
		},
		[events, persistField],
	);

	/** 界面字号变更 */
	const handleFontChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const raw = Number(event.target.value);
			if (!Number.isFinite(raw)) {
				return;
			}
			const font = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(raw)));
			persistField({ font }, 'font');
		},
		[persistField],
	);

	/** 渲染开关行 */
	const renderToggle = useCallback(
		(key: keyof PetSettings, labelKey: string) => (
			<ToggleRow>
				<ToggleTextCol>
					<ToggleLabel>{t(labelKey)}</ToggleLabel>
					<FieldHint>{t(`${labelKey}Hint`)}</FieldHint>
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
				<PetBlockTitle>{t('settings.general.petRhythmGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petRhythmGroupDesc')}</PetBlockDesc>
				<SliderRow>
					<ToggleLabel>{t('settings.general.petWhisperMinutes')}</ToggleLabel>
					<NumberInput
						type="number"
						min={WHISPER_MIN}
						max={WHISPER_MAX}
						step={1}
						value={Math.round(events.whisper / 60)}
						aria-label={t('settings.general.petWhisperMinutes')}
						disabled={saving}
						onChange={handleWhisperMinutesChange}
					/>
				</SliderRow>
				<SliderRow>
					<ToggleLabel>{t('settings.general.petSleepTalkMinutes')}</ToggleLabel>
					<NumberInput
						type="number"
						min={SLEEP_TALK_MIN}
						max={SLEEP_TALK_MAX}
						step={1}
						value={Math.round(events.sleepTalk / 60)}
						aria-label={t('settings.general.petSleepTalkMinutes')}
						disabled={saving}
						onChange={handleSleepTalkMinutesChange}
					/>
				</SliderRow>
				<SliderRow>
					<ToggleLabel>{t('settings.general.petFont')}</ToggleLabel>
					<NumberInput
						type="number"
						min={FONT_MIN}
						max={FONT_MAX}
						step={1}
						value={settings.font}
						aria-label={t('settings.general.petFont')}
						disabled={saving}
						onChange={handleFontChange}
					/>
				</SliderRow>
			</PetBlock>

			<PetBlock>
				<PetBlockTitle>{t('settings.general.petNotifyGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petNotifyGroupDesc')}</PetBlockDesc>
				{renderToggle('notificationsEnabled', 'settings.general.petNotificationsEnabled')}
				{renderToggle('notifyWhenFocused', 'settings.general.petNotifyWhenFocused')}
			</PetBlock>
		</>
	);
}
