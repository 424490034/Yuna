/**
 * 「语音合成」区块：全局 TTS 参数 + 入口定制化覆盖。
 *
 * 读写链：本组件 → yunaShell settings:get/set → /ide/settings/rpc → ide-yuna-settings voice 域
 * → 主进程 ttsDispatcher 按入口 profile 选引擎（朗读 / 桌宠 / QQ 语音回复共用）。
 * 挂载位置：设置 → 外部调用 → 语音合成 tab。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
	DEFAULT_VOICE_TTS_SETTINGS,
	normalizeVoiceTtsSettings,
	type TtsEntryId,
	type TtsOverride,
	type VoiceTtsSettings,
} from '../../../vendor/shared/ide/voiceTtsSettings';
import { normalizeTtsRate } from '../../../vendor/shared/ide/ttsSettings';
import {
	useClearTtsCache,
	useTtsCacheStats,
	type TtsCacheStatsResponse,
} from '../../../apis/voice';
import { useI18n } from '../../../i18n';
import { GlobalVoiceTtsCard } from './GlobalVoiceTtsCard';
import { VoiceProfileCard } from './VoiceProfileCard';
import { TtsOverrideCard } from './TtsOverrideCard';
import { TtsOverrideDrawer } from './TtsOverrideDrawer';
import { TTS_OVERRIDE_META, type TtsOverrideMeta } from './ttsOverrideMeta';
import { Section, SectionTitle, CardDesc, OverrideList } from './generalVoiceSection.styles';

/** settings:get 响应中与本区块相关的形状（仅 voice 域；tts 域只读兜底） */
type SettingsSnapshot = {
	tts?: unknown;
	voice?: unknown;
} & Record<string, unknown>;

/** 语音合成区块入参 */
export interface VoiceSynthesisSectionProps {
	/** 渲染进程 shell（null 时不落盘，仅本地编辑） */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 「语音合成」区块
 */
export function VoiceSynthesisSection({ shell }: VoiceSynthesisSectionProps) {
	const { t } = useI18n();
	const [settings, setSettings] = useState<VoiceTtsSettings>(DEFAULT_VOICE_TTS_SETTINGS);
	// info 语速输入框的原始文本（允许临时非法输入，失焦/步进时归一化）
	const [rateDraft, setRateDraft] = useState('');
	const [loadFailed, setLoadFailed] = useState(false);
	// info 当前打开的入口覆盖抽屉
	const [overrideEntry, setOverrideEntry] = useState<TtsOverrideMeta | null>(null);
	// 缓存占用状态
	const [cacheStats, setCacheStats] = useState<TtsCacheStatsResponse | null>(null);
	// 缓存清理中
	const [cacheBusy, setCacheBusy] = useState(false);
	// 缓存信息读取/清理失败
	const [cacheError, setCacheError] = useState(false);
	// 缓存接口
	const [, fetchCacheStats] = useTtsCacheStats();
	const [, clearCache] = useClearTtsCache();
	// 缓存接口最新引用
	const fetchCacheStatsRef = useRef(fetchCacheStats);
	fetchCacheStatsRef.current = fetchCacheStats;
	const clearCacheRef = useRef(clearCache);
	clearCacheRef.current = clearCache;

	// info 挂载时读取缓存占用
	useEffect(() => {
		if (!shell) {
			return undefined;
		}
		let cancelled = false;
		void (async () => {
			try {
				const response = await fetchCacheStatsRef.current();
				if (!cancelled) {
					setCacheStats(response.data);
					setCacheError(false);
				}
			} catch {
				if (!cancelled) {
					setCacheError(true);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [shell]);

	/** 清理缓存并刷新占用 */
	const handleClearCache = useCallback(() => {
		setCacheBusy(true);
		void (async () => {
			try {
				const response = await clearCacheRef.current();
				setCacheStats(response.data);
				setCacheError(false);
			} catch {
				setCacheError(true);
			} finally {
				setCacheBusy(false);
			}
		})();
	}, []);

	// info 挂载时经 settings:get 读取 voice 域回显（旧 tts 域仅作系统音色/语速兜底）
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
				const next = normalizeVoiceTtsSettings(snap?.voice, snap?.tts);
				setSettings(next);
				setRateDraft(next.rate === null ? '' : String(next.rate));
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

	/** 写回 voice 域（settings:set 二级合并只携带 TTS 键，不影响 STT 等字段） */
	const persist = useCallback(
		(patch: Partial<VoiceTtsSettings>) => {
			const next: VoiceTtsSettings = { ...settings, ...patch };
			setSettings(next);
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
						systemVoice: next.systemVoice,
						ttsRate: next.rate,
						ttsVolume: next.volume,
						duckGain: next.duckGain,
						streamReadAloud: next.streamReadAloud,
						ttsOverrides: next.overrides,
						ttsCacheEnabled: next.ttsCacheEnabled,
						ttsCacheLimitMb: next.ttsCacheLimitMb,
						voiceProfiles: next.voiceProfiles,
						voiceBindings: next.voiceBindings,
					},
				})
				.catch(() => undefined);
		},
		[shell, settings],
	);

	/** 提交语速（失焦/回车归一化） */
	const commitRate = useCallback(() => {
		const next = normalizeTtsRate(rateDraft === '' ? NaN : Number(rateDraft));
		setRateDraft(next === null ? '' : String(next));
		persist({ rate: next });
	}, [rateDraft, persist]);

	/** 语速步进 */
	const stepRate = useCallback(
		(delta: number) => {
			const base = normalizeTtsRate(rateDraft === '' ? NaN : Number(rateDraft)) ?? 0;
			const next = normalizeTtsRate(base + delta);
			setRateDraft(next === null ? '' : String(next));
			persist({ rate: next });
		},
		[rateDraft, persist],
	);

	/** 提交入口覆盖（undefined=删除该入口覆盖） */
	const persistOverride = useCallback(
		(entry: TtsEntryId, override: TtsOverride | undefined) => {
			const overrides = { ...settings.overrides };
			if (override && Object.keys(override).length > 0) {
				overrides[entry] = override;
			} else {
				delete overrides[entry];
			}
			persist({ overrides });
		},
		[persist, settings.overrides],
	);

	/** 提交入口音色档案绑定（空串=清除绑定跟随全局） */
	const persistBinding = useCallback(
		(entry: TtsEntryId, profileId: string) => {
			const bindings = { ...settings.voiceBindings };
			if (profileId) {
				bindings[entry] = profileId;
			} else {
				delete bindings[entry];
			}
			persist({ voiceBindings: bindings });
		},
		[persist, settings.voiceBindings],
	);

	/** 恢复默认（引擎/音色/模型/语速/音量/覆盖全部重置） */
	const handleReset = useCallback(() => {
		setRateDraft('');
		persist({ ...DEFAULT_VOICE_TTS_SETTINGS });
	}, [persist]);

	return (
		<>
			<GlobalVoiceTtsCard
				settings={settings}
				rateDraft={rateDraft}
				onRateDraftChange={setRateDraft}
				onRateCommit={commitRate}
				onRateStep={stepRate}
				onVolumeChange={(volume) => persist({ volume })}
				onPatch={persist}
				onReset={handleReset}
				writable={shell !== null}
				loadFailed={loadFailed}
				cacheStats={cacheStats}
				cacheBusy={cacheBusy}
				cacheError={cacheError}
				onClearCache={handleClearCache}
			/>

			<VoiceProfileCard
				profiles={settings.voiceProfiles}
				bindings={settings.voiceBindings}
				onProfilesChange={(profiles) => persist({ voiceProfiles: profiles })}
				onBindingChange={persistBinding}
			/>

			<Section className="ref-voice-section ref-voice-section--tts-overrides">
				<SectionTitle>{t('settings.general.ttsOverrideTitle')}</SectionTitle>
				<CardDesc>{t('settings.general.ttsOverrideLead')}</CardDesc>
				<OverrideList>
					{TTS_OVERRIDE_META.map((meta) => (
						<TtsOverrideCard
							key={meta.id}
							meta={meta}
							settings={settings}
							onEdit={() => setOverrideEntry(meta)}
							onReset={() => persistOverride(meta.id, undefined)}
						/>
					))}
				</OverrideList>
			</Section>

			<TtsOverrideDrawer
				open={overrideEntry !== null}
				meta={overrideEntry ?? TTS_OVERRIDE_META[0]}
				settings={settings}
				onClose={() => setOverrideEntry(null)}
				onChange={(override) => {
					if (overrideEntry) {
						persistOverride(overrideEntry.id, override);
					}
				}}
				onBindingChange={persistBinding}
			/>
		</>
	);
}
