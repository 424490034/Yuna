/** TTS 入口定制化配置卡片（展示跟随全局/自定义摘要，点击进入抽屉） */

import { useMemo } from 'react';
import {
	hasTtsOverride,
	resolveTtsProfile,
	type VoiceTtsSettings,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { useI18n } from '../../../i18n';
import {
	OverrideCard,
	OverrideCardActions,
	OverrideCardDesc,
	OverrideCardText,
	OverrideCardTitle,
	ResetButton,
} from './generalVoiceSection.styles';
import { describeTtsProfile, type TtsOverrideMeta } from './ttsOverrideMeta';

/** 入口覆盖卡片入参 */
export interface TtsOverrideCardProps {
	/** 入口元信息 */
	meta: TtsOverrideMeta;
	/** 当前语音合成设置 */
	settings: VoiceTtsSettings;
	/** 打开抽屉编辑 */
	onEdit: () => void;
	/** 恢复跟随全局 */
	onReset: () => void;
}

/**
 * TTS 入口覆盖卡片
 */
export function TtsOverrideCard({ meta, settings, onEdit, onReset }: TtsOverrideCardProps) {
	const { t } = useI18n();
	/** 是否已有定制化配置 */
	const customized = hasTtsOverride(settings, meta.id);
	/** 解析后的参数摘要 */
	const summary = useMemo(
		() => describeTtsProfile(resolveTtsProfile(settings, meta.id), t),
		[settings, meta.id, t],
	);
	/** 入口绑定的音色档案（悬空绑定不显示） */
	const boundProfile = useMemo(
		() => settings.voiceProfiles.find((profile) => profile.id === settings.voiceBindings[meta.id]),
		[meta.id, settings.voiceBindings, settings.voiceProfiles],
	);

	return (
		<OverrideCard>
			<OverrideCardText>
				<OverrideCardTitle>{t(meta.titleKey)}</OverrideCardTitle>
				{boundProfile ? (
					<OverrideCardDesc>
						{`${t('settings.general.voiceProfileBoundSummary')} · ${boundProfile.label}（${boundProfile.engine === 'edge' ? 'Edge' : 'GPT-SoVITS'}）`}
					</OverrideCardDesc>
				) : null}
				<OverrideCardDesc>
					{customized ? `${t('settings.general.ttsOverrideCustom')} · ${summary}` : t('settings.general.ttsOverrideFollowGlobal')}
				</OverrideCardDesc>
				<OverrideCardDesc>{t(meta.descKey)}</OverrideCardDesc>
			</OverrideCardText>
			<OverrideCardActions>
				{customized ? (
					<ResetButton type="button" onClick={onReset}>
						{t('settings.general.ttsOverrideReset')}
					</ResetButton>
				) : null}
				<ResetButton type="button" onClick={onEdit}>
					{t('settings.general.ttsOverrideEdit')}
				</ResetButton>
			</OverrideCardActions>
		</OverrideCard>
	);
}
