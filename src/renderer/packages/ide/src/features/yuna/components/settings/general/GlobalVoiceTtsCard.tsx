/** 全局语音合成参数卡（引擎 + 音色/模型 + 语速 + 音量 + 恢复默认） */

import { useEffect, useState } from 'react';
import {
	TTS_CACHE_LIMIT_MAX_MB,
	TTS_CACHE_LIMIT_MIN_MB,
	TTS_VOLUME_MAX,
	TTS_VOLUME_MIN,
	normalizeTtsCacheLimitMb,
	type VoiceTtsSettings,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { TTS_RATE_MAX, TTS_RATE_MIN } from '../../../../../../../../../shared/ide/ttsSettings';
import type { TtsCacheStatsResponse } from '../../../apis/voice';
import { useI18n } from '../../../i18n';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { GeneralVoiceTtsEngineFields } from './GeneralVoiceTtsEngineFields';
import {
	Section,
	SectionTitle,
	CardDesc,
	FieldRow,
	FieldLabel,
	SwitchRow,
	SwitchTextCol,
	SwitchTitle,
	NumberInput,
	TextInput,
	FieldHint,
	ActionsRow,
	ResetButton,
	SliderRow,
	VolumeSlider,
	SliderValue,
	CacheUsageText,
} from './generalVoiceSection.styles';

/** 全局参数卡入参 */
export interface GlobalVoiceTtsCardProps {
	/** 当前语音合成设置 */
	settings: VoiceTtsSettings;
	/** 语速输入草稿 */
	rateDraft: string;
	/** 更新语速草稿 */
	onRateDraftChange: (value: string) => void;
	/** 提交语速 */
	onRateCommit: () => void;
	/** 语速步进 */
	onRateStep: (delta: number) => void;
	/** 音量变更 */
	onVolumeChange: (volume: number) => void;
	/** 字段补丁（引擎/系统音色） */
	onPatch: (patch: Partial<VoiceTtsSettings>) => void;
	/** 恢复默认 */
	onReset: () => void;
	/** 是否可写（shell 存在） */
	writable: boolean;
	/** 读取失败提示 */
	loadFailed: boolean;
	/** 缓存占用状态 */
	cacheStats: TtsCacheStatsResponse | null;
	/** 缓存清理中 */
	cacheBusy: boolean;
	/** 缓存信息读取/清理失败 */
	cacheError: boolean;
	/** 清理缓存 */
	onClearCache: () => void;
}

/**
 * 全局语音合成参数卡
 */
export function GlobalVoiceTtsCard({
	settings,
	rateDraft,
	onRateDraftChange,
	onRateCommit,
	onRateStep,
	onVolumeChange,
	onPatch,
	onReset,
	writable,
	loadFailed,
	cacheStats,
	cacheBusy,
	cacheError,
	onClearCache,
}: GlobalVoiceTtsCardProps) {
	const { t } = useI18n();
	// 缓存容量输入草稿（失焦/回车时归一化提交）
	const [cacheLimitDraft, setCacheLimitDraft] = useState(
		String(settings.ttsCacheLimitMb),
	);

	// 外部设置变化时同步草稿
	useEffect(() => {
		setCacheLimitDraft(String(settings.ttsCacheLimitMb));
	}, [settings.ttsCacheLimitMb]);

	/** 提交缓存容量 */
	const commitCacheLimit = () => {
		const next = normalizeTtsCacheLimitMb(Number(cacheLimitDraft));
		setCacheLimitDraft(String(next));
		onPatch({ ttsCacheLimitMb: next });
	};

	/** 缓存占用展示（MB） */
	const usedMb = ((cacheStats?.usedBytes ?? 0) / 1024 / 1024).toFixed(1);
	/** 容量展示（MB，跟随当前设置） */
	const limitMb = settings.ttsCacheLimitMb.toFixed(0);

	return (
		<Section className="ref-voice-section ref-voice-section--tts">
			<SectionTitle>{t('settings.general.voiceTitle')}</SectionTitle>
			<CardDesc>{t('settings.general.voiceLead')}</CardDesc>

			<GeneralVoiceTtsEngineFields settings={settings} onPatch={onPatch} />

			{settings.ttsEngine === 'system' ? (
				<FieldRow>
					<FieldLabel htmlFor="ref-settings-tts-voice">
						{t('settings.general.voiceName')}
					</FieldLabel>
					<TextInput
						id="ref-settings-tts-voice"
						type="text"
						value={settings.systemVoice}
						spellCheck={false}
						placeholder={t('settings.general.voicePlaceholder')}
						aria-label={t('settings.general.voiceName')}
						onChange={(event) => onPatch({ systemVoice: event.target.value })}
					/>
					<FieldHint>{t('settings.general.voiceHint')}</FieldHint>
				</FieldRow>
			) : null}

			<FieldRow>
				<FieldLabel htmlFor="ref-settings-tts-rate">
					{t('settings.general.voiceRate')}
				</FieldLabel>
				<ActionsRow>
					<button
						type="button"
						className="ref-voice-step"
						onClick={() => onRateStep(-1)}
						aria-label={t('settings.general.voiceRateDecrease')}
						disabled={!writable}
					>
						−1
					</button>
					<NumberInput
						id="ref-settings-tts-rate"
						type="number"
						min={TTS_RATE_MIN}
						max={TTS_RATE_MAX}
						step={1}
						value={rateDraft}
						aria-label={t('settings.general.voiceRate')}
						onChange={(event) => onRateDraftChange(event.target.value)}
						onBlur={onRateCommit}
						onKeyDown={(event) => {
							if (event.key === 'Enter') {
								onRateCommit();
							}
						}}
					/>
					<button
						type="button"
						className="ref-voice-step"
						onClick={() => onRateStep(1)}
						aria-label={t('settings.general.voiceRateIncrease')}
						disabled={!writable}
					>
						+1
					</button>
				</ActionsRow>
				<FieldHint>{t('settings.general.voiceRateHint')}</FieldHint>
			</FieldRow>

			<FieldRow>
				<FieldLabel htmlFor="ref-settings-tts-volume">
					{t('settings.general.ttsVolume')}
				</FieldLabel>
				<SliderRow>
					<VolumeSlider
						id="ref-settings-tts-volume"
						type="range"
						min={TTS_VOLUME_MIN}
						max={TTS_VOLUME_MAX}
						step={1}
						value={settings.volume}
						aria-label={t('settings.general.ttsVolume')}
						onChange={(event) => onVolumeChange(Number(event.target.value))}
					/>
					<SliderValue>{settings.volume}</SliderValue>
				</SliderRow>
				<FieldHint>{t('settings.general.ttsVolumeHint')}</FieldHint>
			</FieldRow>

			<FieldRow>
				<FieldLabel htmlFor="ref-settings-tts-duck-gain">
					{t('settings.general.ttsDuckGain')}
				</FieldLabel>
				<SliderRow>
					<VolumeSlider
						id="ref-settings-tts-duck-gain"
						type="range"
						min={TTS_VOLUME_MIN}
						max={TTS_VOLUME_MAX}
						step={1}
						value={settings.duckGain}
						aria-label={t('settings.general.ttsDuckGain')}
						onChange={(event) => onPatch({ duckGain: Number(event.target.value) })}
					/>
					<SliderValue>{settings.duckGain}%</SliderValue>
				</SliderRow>
				<FieldHint>{t('settings.general.ttsDuckGainHint')}</FieldHint>
			</FieldRow>

			<SwitchRow>
				<SwitchTextCol>
					<SwitchTitle>{t('settings.general.streamReadAloud')}</SwitchTitle>
					<FieldHint>{t('settings.general.streamReadAloudHint')}</FieldHint>
				</SwitchTextCol>
				<button
					type="button"
					className={`ref-settings-toggle ${settings.streamReadAloud ? 'is-on' : ''}`}
					role="switch"
					aria-checked={settings.streamReadAloud}
					aria-label={t('settings.general.streamReadAloud')}
					disabled={!writable}
					onClick={() => onPatch({ streamReadAloud: !settings.streamReadAloud })}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</SwitchRow>

			<SwitchRow>
				<SwitchTextCol>
					<SwitchTitle>{t('settings.general.ttsCacheTitle')}</SwitchTitle>
					<FieldHint>{t('settings.general.ttsCacheHint')}</FieldHint>
				</SwitchTextCol>
				<button
					type="button"
					className={`ref-settings-toggle ${settings.ttsCacheEnabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={settings.ttsCacheEnabled}
					aria-label={t('settings.general.ttsCacheTitle')}
					disabled={!writable}
					onClick={() =>
						onPatch({ ttsCacheEnabled: !settings.ttsCacheEnabled })
					}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</SwitchRow>

			<FieldRow>
				<FieldLabel htmlFor="ref-settings-tts-cache-limit">
					{t('settings.general.ttsCacheLimit')}
				</FieldLabel>
				<NumberInput
					id="ref-settings-tts-cache-limit"
					type="number"
					min={TTS_CACHE_LIMIT_MIN_MB}
					max={TTS_CACHE_LIMIT_MAX_MB}
					step={16}
					value={cacheLimitDraft}
					disabled={!writable || !settings.ttsCacheEnabled}
					aria-label={t('settings.general.ttsCacheLimit')}
					onChange={(event) => setCacheLimitDraft(event.target.value)}
					onBlur={commitCacheLimit}
					onKeyDown={(event) => {
						if (event.key === 'Enter') {
							commitCacheLimit();
						}
					}}
				/>
				<FieldHint>{t('settings.general.ttsCacheLimitHint')}</FieldHint>
			</FieldRow>

			<FieldRow>
				<ActionsRow>
					<CacheUsageText>
						{t('settings.general.ttsCacheUsage', { used: usedMb, limit: limitMb })}
					</CacheUsageText>
					<ResetButton
						type="button"
						disabled={!writable || cacheBusy || (cacheStats?.usedBytes ?? 0) <= 0}
						onClick={() => {
							// info 清除缓存为破坏性动作，先二次确认
							settingsOverlayConfirm({
								title: t('settings.general.ttsCacheClear'),
								onOk: onClearCache,
							});
						}}
					>
						{cacheBusy
							? t('settings.general.ttsCacheClearing')
							: t('settings.general.ttsCacheClear')}
					</ResetButton>
				</ActionsRow>
				{cacheError ? (
					<FieldHint>{t('settings.general.ttsCacheLoadFailed')}</FieldHint>
				) : null}
			</FieldRow>

			{loadFailed ? <FieldHint>{t('settings.general.voiceLoadFailed')}</FieldHint> : null}
			<ActionsRow>
				<ResetButton
					type="button"
					onClick={() => {
						// info 恢复默认为破坏性动作，先二次确认
						settingsOverlayConfirm({
							title: t('settings.general.voiceReset'),
							danger: true,
							onOk: onReset,
						});
					}}
				>
					{t('settings.general.voiceReset')}
				</ResetButton>
			</ActionsRow>
		</Section>
	);
}
