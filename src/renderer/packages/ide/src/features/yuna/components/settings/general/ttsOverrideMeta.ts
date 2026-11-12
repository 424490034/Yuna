/** TTS 入口定制化配置元数据与摘要文案 */

import { LOCAL_TTS_MODELS } from '../../../../../../../../../shared/ide/localVoiceModels';
import type {
	TtsEntryId,
	TtsVoiceParams,
	VoiceTtsEngine,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';

/** 入口元信息 */
export interface TtsOverrideMeta {
	/** 入口标识 */
	id: TtsEntryId;
	/** 标题文案键 */
	titleKey: string;
	/** 描述文案键 */
	descKey: string;
}

/** 三个可定制入口（与全局卡分开展示） */
export const TTS_OVERRIDE_META: readonly TtsOverrideMeta[] = [
	{
		id: 'readAloud',
		titleKey: 'settings.general.ttsOverrideReadAloud',
		descKey: 'settings.general.ttsOverrideReadAloudDesc',
	},
	{
		id: 'pet',
		titleKey: 'settings.general.ttsOverridePet',
		descKey: 'settings.general.ttsOverridePetDesc',
	},
	{
		id: 'onebot',
		titleKey: 'settings.general.ttsOverrideOnebot',
		descKey: 'settings.general.ttsOverrideOnebotDesc',
	},
];

/** 引擎展示名文案键 */
export const TTS_ENGINE_LABEL_KEY: Record<VoiceTtsEngine, string> = {
	system: 'settings.general.voiceEngineSystem',
	edge: 'settings.general.voiceEngineEdge',
	local: 'settings.general.voiceEngineLocal',
};

/**
 * 生成 TTS 参数摘要（引擎 + 当前引擎对应音色/模型 + 语速/音量）
 * @param profile 已合并的 TTS 参数
 * @param t i18n 翻译函数
 * @returns 摘要文案
 */
export function describeTtsProfile(
	profile: TtsVoiceParams,
	t: (key: string) => string,
): string {
	/** 引擎展示名 */
	const engine = t(TTS_ENGINE_LABEL_KEY[profile.engine]);
	/** 音色/模型展示名 */
	const voice =
		profile.engine === 'edge'
			? profile.edgeVoice
			: profile.engine === 'local'
				? `${LOCAL_TTS_MODELS[profile.localTtsModel].label}${
						profile.localTtsVoice ? ` · ${profile.localTtsVoice}` : ''
					}`
				: profile.systemVoice || t('settings.general.voiceDefaultPlaceholder');
	/** 语速展示 */
	const rate = profile.rate === null ? t('settings.general.voiceRateUnset') : String(profile.rate);
	return `${engine} · ${voice} · ${t('settings.general.voiceRateShort')} ${rate} · ${t('settings.general.voiceVolumeShort')} ${profile.volume}`;
}
