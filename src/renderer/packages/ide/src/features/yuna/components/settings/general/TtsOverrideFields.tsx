/** TTS 入口覆盖抽屉的字段组（引擎 + 音色/模型 + 语速 + 音量） */

import { useMemo } from 'react';
import type { ChangeEvent } from 'react';
import {
	EDGE_TTS_VOICES,
	TTS_VOLUME_MAX,
	TTS_VOLUME_MIN,
	type TtsEntryId,
	type TtsOverride,
	type TtsVoiceParams,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { TTS_RATE_MAX, TTS_RATE_MIN } from '../../../../../../../../../shared/ide/ttsSettings';
import { LOCAL_TTS_MODELS } from '../../../../../../../../../shared/ide/localVoiceModels';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import { KokoroVoiceField } from './KokoroVoiceField';
import {
	FieldHint,
	FieldLabel,
	FieldRow,
	NumberInput,
	SliderRow,
	SliderValue,
	TextInput,
	VolumeSlider,
} from './generalVoiceSection.styles';
import { TTS_ENGINE_LABEL_KEY } from './ttsOverrideMeta';

/** 字段组入参 */
export interface TtsOverrideFieldsProps {
	/** 入口标识（用于表单 id） */
	entryId: TtsEntryId;
	/** 当前生效参数（草稿 + 全局） */
	effective: TtsVoiceParams;
	/** 覆盖草稿 */
	draft: TtsOverride;
	/** 是否可编辑（跟随全局时禁用） */
	disabled: boolean;
	/** 提交草稿补丁 */
	onApply: (next: TtsOverride) => void;
	/** 语速输入草稿 */
	rateDraft: string;
	/** 更新语速草稿 */
	onRateDraftChange: (value: string) => void;
	/** 提交语速 */
	onRateCommit: () => void;
}

/**
 * TTS 入口覆盖字段组
 */
export function TtsOverrideFields({
	entryId,
	effective,
	draft,
	disabled,
	onApply,
	rateDraft,
	onRateDraftChange,
	onRateCommit,
}: TtsOverrideFieldsProps) {
	const { t } = useI18n();
	/** 引擎选项 */
	const engineOptions = useMemo(
		() => [
			{ value: 'system', label: t(TTS_ENGINE_LABEL_KEY.system) },
			{ value: 'edge', label: t(TTS_ENGINE_LABEL_KEY.edge) },
			{ value: 'local', label: t(TTS_ENGINE_LABEL_KEY.local) },
		],
		[t],
	);
	/** Edge 音色选项 */
	const edgeOptions = useMemo(
		() => EDGE_TTS_VOICES.map((item) => ({ value: item.value, label: item.label })),
		[],
	);
	/** 本地模型选项 */
	const localModelOptions = useMemo(
		() => [
			{ value: 'mms-en', label: t('settings.general.voiceLocalModelMmsEn') },
			{ value: 'piper-zh', label: t('settings.general.voiceLocalModelPiperZh') },
			{ value: 'kokoro', label: t('settings.general.voiceLocalModelKokoro') },
			{ value: 'gptsovits', label: t('settings.general.voiceLocalModelGptSovits') },
		],
		[t],
	);
	/** 语速输入变更 */
	const handleRateChange = (event: ChangeEvent<HTMLInputElement>) =>
		onRateDraftChange(event.target.value);

	return (
		<>
			<FieldRow>
				<FieldLabel htmlFor={`tts-override-engine-${entryId}`}>
					{t('settings.general.voiceEngine')}
				</FieldLabel>
				<VoidSelect
					id={`tts-override-engine-${entryId}`}
					ariaLabel={t('settings.general.voiceEngine')}
					value={effective.engine}
					disabled={disabled}
					options={engineOptions}
					onChange={(value) => onApply({ ...draft, engine: value as TtsOverride['engine'] })}
				/>
			</FieldRow>

			{effective.engine === 'system' ? (
				<FieldRow>
					<FieldLabel htmlFor={`tts-override-system-voice-${entryId}`}>
						{t('settings.general.voiceName')}
					</FieldLabel>
					<TextInput
						id={`tts-override-system-voice-${entryId}`}
						type="text"
						value={effective.systemVoice}
						spellCheck={false}
						placeholder={t('settings.general.voicePlaceholder')}
						aria-label={t('settings.general.voiceName')}
						disabled={disabled}
						onChange={(event) => onApply({ ...draft, systemVoice: event.target.value })}
					/>
				</FieldRow>
			) : null}

			{effective.engine === 'edge' ? (
				<FieldRow>
					<FieldLabel htmlFor={`tts-override-edge-voice-${entryId}`}>
						{t('settings.general.voiceEdgeVoice')}
					</FieldLabel>
					<VoidSelect
						id={`tts-override-edge-voice-${entryId}`}
						ariaLabel={t('settings.general.voiceEdgeVoice')}
						value={effective.edgeVoice}
						disabled={disabled}
						options={edgeOptions}
						onChange={(value) => onApply({ ...draft, edgeVoice: value })}
					/>
				</FieldRow>
			) : null}

			{effective.engine === 'local' ? (
				<>
					<FieldRow>
						<FieldLabel htmlFor={`tts-override-local-model-${entryId}`}>
							{t('settings.general.voiceLocalModel')}
						</FieldLabel>
						<VoidSelect
							id={`tts-override-local-model-${entryId}`}
							ariaLabel={t('settings.general.voiceLocalModel')}
							value={effective.localTtsModel}
							disabled={disabled}
							options={localModelOptions}
							onChange={(value) =>
								onApply({
									...draft,
									localTtsModel: value as TtsOverride['localTtsModel'],
								})
							}
						/>
						<FieldHint>
							{LOCAL_TTS_MODELS[effective.localTtsModel]?.description ?? ''}
						</FieldHint>
					</FieldRow>
					{effective.localTtsModel === 'kokoro' ? (
						<KokoroVoiceField
							id={`tts-override-kokoro-voice-${entryId}`}
							value={effective.localTtsVoice}
							disabled={disabled}
							onChange={(voice) => onApply({ ...draft, localTtsVoice: voice })}
						/>
					) : (
						<FieldRow>
							<FieldLabel htmlFor={`tts-override-local-voice-${entryId}`}>
								{t('settings.general.voiceName')}
							</FieldLabel>
							<TextInput
								id={`tts-override-local-voice-${entryId}`}
								type="text"
								value={effective.localTtsVoice}
								spellCheck={false}
								placeholder={t('settings.general.voicePlaceholder')}
								aria-label={t('settings.general.voiceName')}
								disabled={disabled}
								onChange={(event) => onApply({ ...draft, localTtsVoice: event.target.value })}
							/>
						</FieldRow>
					)}
				</>
			) : null}

			<FieldRow>
				<FieldLabel htmlFor={`tts-override-rate-${entryId}`}>
					{t('settings.general.voiceRate')}
				</FieldLabel>
				<NumberInput
					id={`tts-override-rate-${entryId}`}
					type="number"
					min={TTS_RATE_MIN}
					max={TTS_RATE_MAX}
					step={1}
					value={rateDraft}
					aria-label={t('settings.general.voiceRate')}
					disabled={disabled}
					onChange={handleRateChange}
					onBlur={onRateCommit}
					onKeyDown={(event) => {
						if (event.key === 'Enter') {
							onRateCommit();
						}
					}}
				/>
				<FieldHint>{t('settings.general.voiceRateHint')}</FieldHint>
			</FieldRow>

			<FieldRow>
				<FieldLabel htmlFor={`tts-override-volume-${entryId}`}>
					{t('settings.general.ttsVolume')}
				</FieldLabel>
				<SliderRow>
					<VolumeSlider
						id={`tts-override-volume-${entryId}`}
						type="range"
						min={TTS_VOLUME_MIN}
						max={TTS_VOLUME_MAX}
						step={1}
						value={effective.volume}
						aria-label={t('settings.general.ttsVolume')}
						disabled={disabled}
						onChange={(event) => onApply({ ...draft, volume: Number(event.target.value) })}
					/>
					<SliderValue>{effective.volume}</SliderValue>
				</SliderRow>
			</FieldRow>
		</>
	);
}
