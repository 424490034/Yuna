/**
 * 通用面板「语音朗读」区块：TTS 音色与语速（持久化域：tts.voice / tts.rate）。
 *
 * 读写链：本组件 → yunaShell settings:get/set → /ide/settings/rpc → ide-yuna-settings tts 域
 * → 主进程 ttsSettingsCore（/speak 与系统朗读宿主共享解析）。
 */

import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_TTS_SETTINGS, TTS_RATE_MAX, TTS_RATE_MIN, normalizeTtsRate, normalizeTtsSettings, type TtsSettings } from '../../../../../../../../../shared/ide/ttsSettings';
import { DEFAULT_VOICE_TTS_SETTINGS, normalizeVoiceTtsSettings, type VoiceTtsSettings } from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { useI18n } from '../../../i18n';
import { GeneralVoiceInputFields } from './GeneralVoiceInputFields';
import { GeneralVoiceTtsEngineFields } from './GeneralVoiceTtsEngineFields';
import {
	Section,
	SectionTitle,
	CardDesc,
	FieldRow,
	FieldLabel,
	TextInput,
	NumberInput,
	FieldHint,
	ActionsRow,
	ResetButton,
} from './generalVoiceSection.styles';

/** settings:get 响应中与本区块相关的形状（其余键随 settings:set 原样透传） */
type SettingsSnapshot = {
	tts?: unknown;
	voice?: unknown;
} & Record<string, unknown>;

interface GeneralVoiceSectionProps {
	/** 渲染进程 shell（null 时不落盘，仅本地编辑） */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 通用面板「语音朗读」区块
 */
export function GeneralVoiceSection({ shell }: GeneralVoiceSectionProps) {
	const { t } = useI18n();
	const [tts, setTts] = useState<TtsSettings>(DEFAULT_TTS_SETTINGS);
	const [voiceTts, setVoiceTts] = useState<VoiceTtsSettings>(DEFAULT_VOICE_TTS_SETTINGS);
	// info 语速输入框的原始文本（允许临时非法输入，失焦/步进时归一化）
	const [rateDraft, setRateDraft] = useState<string>('');
	const [loadFailed, setLoadFailed] = useState(false);

	// info 挂载时经 settings:get 读取 tts 域回显
	useEffect(() => {
		let cancelled = false;
		if (!shell) {
			return undefined;
		}
		shell
			.invoke('settings:get')
			.then((snapshot) => {
				if (cancelled) {
					return;
				}
				const snap = snapshot as SettingsSnapshot | undefined;
				const next = normalizeTtsSettings(snap?.tts);
				setTts(next);
				setVoiceTts(normalizeVoiceTtsSettings(snap?.voice));
				setRateDraft(next.rate == null ? '' : String(next.rate));
			})
			.catch(() => {
				if (!cancelled) {
					setLoadFailed(true);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [shell]);

	/** 写回 tts 域（settings:set 二级合并只携带变更字段，不影响其他设置域） */
	const persistTts = useCallback(
		(next: TtsSettings) => {
			setTts(next);
			if (!shell) {
				return;
			}
			void shell.invoke('settings:set', { tts: { voice: next.voice, rate: next.rate } }).catch(() => undefined);
		},
		[shell],
	);

	/** 写回 voice 域的合成引擎字段（二级合并保留 stt 字段） */
	const persistVoiceTts = useCallback(
		(patch: Partial<VoiceTtsSettings>) => {
			const next = { ...voiceTts, ...patch };
			setVoiceTts(next);
			if (!shell) {
				return;
			}
			void shell
				.invoke('settings:set', {
					voice: {
						ttsEngine: next.ttsEngine,
						edgeVoice: next.edgeVoice,
						localTtsModel: next.localTtsModel,
						localTtsVoice: next.localTtsVoice,
					},
				})
				.catch(() => undefined);
		},
		[shell, voiceTts],
	);

	/** 音色变更（点分 id：tts.voice） */
	const handleVoiceChange = useCallback(
		(event: React.ChangeEvent<HTMLInputElement>) => {
			const voice = event.target.value;
			persistTts({ ...tts, voice: voice.trim() ? voice : '' });
		},
		[tts, persistTts],
	);

	/** 语速草稿变更（仅更新输入框文本） */
	const handleRateDraftChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
		setRateDraft(event.target.value);
	}, []);

	/** 语速步进（点分 id：tts.rate；步进后立即归一化落盘） */
	const handleRateStep = useCallback(
		(delta: number) => {
			const base = normalizeTtsRate(rateDraft === '' ? NaN : Number(rateDraft)) ?? 0;
			const next = normalizeTtsRate(base + delta);
			setRateDraft(next == null ? '' : String(next));
			persistTts({ ...tts, rate: next });
		},
		[rateDraft, tts, persistTts],
	);

	/** 语速输入提交（失焦/回车时归一化） */
	const handleRateCommit = useCallback(() => {
		const next = normalizeTtsRate(rateDraft === '' ? NaN : Number(rateDraft));
		setRateDraft(next == null ? '' : String(next));
		persistTts({ ...tts, rate: next });
	}, [rateDraft, tts, persistTts]);

	/** 恢复默认（系统音色清空 + 语速未设置 + 引擎默认） */
	const handleReset = useCallback(() => {
		setRateDraft('');
		persistTts({ ...DEFAULT_TTS_SETTINGS });
		persistVoiceTts({ ...DEFAULT_VOICE_TTS_SETTINGS });
	}, [persistTts, persistVoiceTts]);

	return (
		<>
		<Section>
			<SectionTitle>{t('settings.general.voiceTitle')}</SectionTitle>
			<CardDesc>{t('settings.general.voiceLead')}</CardDesc>

			<GeneralVoiceTtsEngineFields settings={voiceTts} onPatch={persistVoiceTts} />

			{voiceTts.ttsEngine === 'system' ? (
				<>
					<FieldRow>
						<FieldLabel htmlFor="ref-settings-tts-voice">{t('settings.general.voiceName')}</FieldLabel>
						<TextInput
							id="ref-settings-tts-voice"
							type="text"
							value={tts.voice}
							spellCheck={false}
							placeholder={t('settings.general.voicePlaceholder')}
							aria-label={t('settings.general.voiceName')}
							onChange={handleVoiceChange}
						/>
						<FieldHint>{t('settings.general.voiceHint')}</FieldHint>
					</FieldRow>

					<FieldRow>
						<FieldLabel htmlFor="ref-settings-tts-rate">{t('settings.general.voiceRate')}</FieldLabel>
						<ActionsRow>
							<button
								type="button"
								className="ref-settings-add-model ref-settings-add-model--small"
								onClick={() => handleRateStep(-1)}
								aria-label={t('settings.general.voiceRateDecrease')}
								disabled={!shell}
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
								onChange={handleRateDraftChange}
								onBlur={handleRateCommit}
								onKeyDown={(event) => {
									if (event.key === 'Enter') {
										handleRateCommit();
									}
								}}
							/>
							<button
								type="button"
								className="ref-settings-add-model ref-settings-add-model--small"
								onClick={() => handleRateStep(1)}
								aria-label={t('settings.general.voiceRateIncrease')}
								disabled={!shell}
							>
								+1
							</button>
						</ActionsRow>
						<FieldHint>{t('settings.general.voiceRateHint')}</FieldHint>
					</FieldRow>
				</>
			) : null}

			{loadFailed ? <FieldHint>{t('settings.general.voiceLoadFailed')}</FieldHint> : null}
			<ActionsRow>
				<ResetButton type="button" onClick={handleReset}>
					{t('settings.general.voiceReset')}
				</ResetButton>
			</ActionsRow>
		</Section>

		<GeneralVoiceInputFields shell={shell} />
		</>
	);
}
