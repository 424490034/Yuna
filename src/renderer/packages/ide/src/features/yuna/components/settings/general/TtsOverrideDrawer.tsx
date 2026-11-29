/** TTS 入口定制化配置抽屉（跟随全局 / 自定义四项参数） */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Drawer } from 'antd';
import {
	hasTtsOverride,
	resolveTtsProfile,
	type TtsOverride,
	type VoiceProfile,
	type VoiceTtsSettings,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { normalizeTtsRate } from '../../../../../../../../../shared/ide/ttsSettings';
import { useI18n } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import {
	FieldHint,
	FieldLabel,
	FieldRow,
	SegmentButton,
	SegmentRow,
} from './generalVoiceSection.styles';
import { TtsOverrideFields } from './TtsOverrideFields';
import { VoidSelect } from '../../common/VoidSelect';
import type { TtsOverrideMeta } from './ttsOverrideMeta';

/** 抽屉入参 */
export interface TtsOverrideDrawerProps {
	/** 是否可见 */
	open: boolean;
	/** 入口元信息 */
	meta: TtsOverrideMeta;
	/** 当前语音合成设置 */
	settings: VoiceTtsSettings;
	/** 关闭抽屉 */
	onClose: () => void;
	/** 提交覆盖配置（undefined=跟随全局） */
	onChange: (override: TtsOverride | undefined) => void;
	/** 提交入口音色档案绑定（空串=跟随全局） */
	onBindingChange: (entry: TtsOverrideMeta['id'], profileId: string) => void;
}

/**
 * TTS 入口覆盖抽屉
 */
export function TtsOverrideDrawer({
	open,
	meta,
	settings,
	onClose,
	onChange,
	onBindingChange,
}: TtsOverrideDrawerProps) {
	const { t } = useI18n();
	/** 是否自定义（false=跟随全局） */
	const [custom, setCustom] = useState(false);
	/** 覆盖草稿（仅自定义模式有效） */
	const [draft, setDraft] = useState<TtsOverride>({});
	/** 语速输入草稿 */
	const [rateDraft, setRateDraft] = useState('');
	/** 最新设置引用（打开抽屉时取快照，避免每次落盘重置草稿） */
	const settingsRef = useRef(settings);
	settingsRef.current = settings;

	/** 打开抽屉时按当前入口初始化草稿 */
	useEffect(() => {
		if (!open) {
			return;
		}
		const latest = settingsRef.current;
		const hasOverride = hasTtsOverride(latest, meta.id);
		const profile = resolveTtsProfile(latest, meta.id);
		setCustom(hasOverride);
		setDraft(hasOverride ? { ...latest.overrides[meta.id] } : profile);
		setRateDraft(profile.rate === null ? '' : String(profile.rate));
		// info 仅在打开/切换入口时初始化，落盘回写不覆盖正在编辑的草稿
	}, [open, meta.id]);

	/** 全局解析结果（自定义模式未覆盖的字段继续跟随全局） */
	const globalProfile = useMemo(() => resolveTtsProfile(settings, meta.id), [settings, meta.id]);
	/** 当前展示参数 */
	const effective = useMemo(
		() => ({ ...globalProfile, ...(custom ? draft : {}) }),
		[globalProfile, custom, draft],
	);

	/** 应用草稿并提交 */
	const applyDraft = useCallback(
		(next: TtsOverride) => {
			setDraft(next);
			onChange(next);
		},
		[onChange],
	);

	/** 切换自定义/跟随全局 */
	const handleModeChange = useCallback(
		(nextCustom: boolean) => {
			if (nextCustom === custom) {
				return;
			}
			setCustom(nextCustom);
			if (!nextCustom) {
				setDraft({});
				onChange(undefined);
				return;
			}
			// info 切到自定义时只固化引擎，其余字段继续跟随全局（避免无改动也留下全量覆盖）
			const current = resolveTtsProfile(settingsRef.current, meta.id);
			const seeded: TtsOverride = { engine: current.engine };
			setDraft(seeded);
			setRateDraft(current.rate === null ? '' : String(current.rate));
			onChange(seeded);
		},
		[custom, meta.id, onChange],
	);

	/** 提交语速（失焦/回车归一化；未改动时不固化入口覆盖） */
	const commitRate = useCallback(() => {
		const next = normalizeTtsRate(rateDraft === '' ? NaN : Number(rateDraft));
		setRateDraft(next === null ? '' : String(next));
		if (draft.rate === undefined && next === effective.rate) {
			return;
		}
		applyDraft({ ...draft, rate: next });
	}, [applyDraft, draft, effective.rate, rateDraft]);

	return (
		<Drawer
			open={open}
			title={`${t(meta.titleKey)} · ${t('settings.general.ttsOverrideEdit')}`}
			width={480}
			destroyOnHidden
			onClose={onClose}
			rootClassName="ref-builtin-drawer ref-tts-override-drawer"
			getContainer={getYunaRootPopupContainer}
		>
			<FieldRow>
				<FieldLabel htmlFor={`ref-tts-binding-${meta.id}`}>
					{t('settings.general.voiceProfileBind')}
				</FieldLabel>
				<VoidSelect
					id={`ref-tts-binding-${meta.id}`}
					ariaLabel={t('settings.general.voiceProfileBind')}
					value={settings.voiceBindings[meta.id] ?? ''}
					options={[
						{ value: '', label: t('settings.general.voiceProfileBindFollowGlobal') },
						...settings.voiceProfiles.map((profile: VoiceProfile) => ({
							value: profile.id,
							label: `${profile.label}（${profile.engine === 'edge' ? 'Edge' : 'GPT-SoVITS'}）`,
						})),
					]}
					onChange={(value) => onBindingChange(meta.id, value)}
				/>
				<FieldHint>{t('settings.general.voiceProfileBindHint')}</FieldHint>
			</FieldRow>

			<FieldRow>
				<SegmentRow role="group" aria-label={t('settings.general.ttsOverrideMode')}>
					<SegmentButton
						type="button"
						$active={!custom}
						aria-pressed={!custom}
						onClick={() => handleModeChange(false)}
					>
						{t('settings.general.ttsOverrideFollowGlobal')}
					</SegmentButton>
					<SegmentButton
						type="button"
						$active={custom}
						aria-pressed={custom}
						onClick={() => handleModeChange(true)}
					>
						{t('settings.general.ttsOverrideCustom')}
					</SegmentButton>
				</SegmentRow>
				<FieldHint>{t('settings.general.ttsOverrideModeHint')}</FieldHint>
			</FieldRow>

			<TtsOverrideFields
				entryId={meta.id}
				effective={effective}
				draft={draft}
				disabled={!custom}
				onApply={applyDraft}
				rateDraft={rateDraft}
				onRateDraftChange={setRateDraft}
				onRateCommit={commitRate}
			/>
		</Drawer>
	);
}
