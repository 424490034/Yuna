/**
 * 桌宠语音播报子开关组：按内容分类控制播报。
 */

import { useCallback } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useI18n } from '../../../i18n';
import { ToggleRow, ToggleTextCol, ToggleLabel, FieldHint } from './generalPetSection.styles';

/** 语音播报子开关字段 */
export type VoiceAnnounceSwitchKey =
	| 'voiceAnnounceApproval'
	| 'voiceAnnounceWorkStart'
	| 'voiceAnnounceWorkEnd'
	| 'voiceAnnounceSubtask'
	| 'voiceAnnounceLongWork'
	| 'voiceAnnounceMilestone'
	| 'voiceAnnounceInteraction';

/** 语音播报子开关配置 */
const VOICE_ANNOUNCE_SWITCHES: ReadonlyArray<{
	key: VoiceAnnounceSwitchKey;
	labelKey: string;
	hintKey: string;
}> = [
	{
		key: 'voiceAnnounceApproval',
		labelKey: 'settings.general.petVoiceAnnounceApproval',
		hintKey: 'settings.general.petVoiceAnnounceApprovalHint',
	},
	{
		key: 'voiceAnnounceWorkStart',
		labelKey: 'settings.general.petVoiceAnnounceWorkStart',
		hintKey: 'settings.general.petVoiceAnnounceWorkStartHint',
	},
	{
		key: 'voiceAnnounceWorkEnd',
		labelKey: 'settings.general.petVoiceAnnounceWorkEnd',
		hintKey: 'settings.general.petVoiceAnnounceWorkEndHint',
	},
	{
		key: 'voiceAnnounceSubtask',
		labelKey: 'settings.general.petVoiceAnnounceSubtask',
		hintKey: 'settings.general.petVoiceAnnounceSubtaskHint',
	},
	{
		key: 'voiceAnnounceLongWork',
		labelKey: 'settings.general.petVoiceAnnounceLongWork',
		hintKey: 'settings.general.petVoiceAnnounceLongWorkHint',
	},
	{
		key: 'voiceAnnounceMilestone',
		labelKey: 'settings.general.petVoiceAnnounceMilestone',
		hintKey: 'settings.general.petVoiceAnnounceMilestoneHint',
	},
	{
		key: 'voiceAnnounceInteraction',
		labelKey: 'settings.general.petVoiceAnnounceInteraction',
		hintKey: 'settings.general.petVoiceAnnounceInteractionHint',
	},
];

/** 子开关组入参 */
export interface PetVoiceAnnounceSwitchesProps {
	/** 当前设置 */
	settings: PetSettings;
	/** 保存中 */
	saving: boolean;
	/** 字段补丁持久化 */
	persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
}

/**
 * 桌宠语音播报子开关组
 */
export function PetVoiceAnnounceSwitches(props: PetVoiceAnnounceSwitchesProps) {
	const { settings, saving, persistField } = props;
	const { t } = useI18n();

	/** 切换子开关 */
	const handleToggle = useCallback(
		(key: VoiceAnnounceSwitchKey) => {
			persistField({ [key]: !settings[key] }, key);
		},
		[settings, persistField],
	);

	return (
		<>
			{VOICE_ANNOUNCE_SWITCHES.map((item) => (
				<ToggleRow key={item.key}>
					<ToggleTextCol>
						<ToggleLabel>{t(item.labelKey)}</ToggleLabel>
						<FieldHint>{t(item.hintKey)}</FieldHint>
					</ToggleTextCol>
					<button
						type="button"
						className={`ref-settings-toggle ${settings[item.key] ? 'is-on' : ''}`}
						role="switch"
						aria-checked={settings[item.key]}
						aria-label={t(item.labelKey)}
						disabled={saving}
						onClick={() => handleToggle(item.key)}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</ToggleRow>
			))}
		</>
	);
}
