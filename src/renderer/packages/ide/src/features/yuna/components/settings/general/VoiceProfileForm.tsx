/** 音色档案编辑表单（行内展开：名称/引擎/音色/语速/音量，保存与取消） */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EDGE_TTS_VOICES,
  type VoiceProfile,
  type VoiceProfileEngine,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { useI18n } from '../../../i18n';
import { VoidSelect } from '../../common/VoidSelect';
import {
  ActionsRow,
  FieldHint,
  FieldLabel,
  FieldRow,
  NumberInput,
  ProfileFormBox,
  ResetButton,
  TextInput,
} from './generalVoiceSection.styles';

/** Edge 自定义音色名合法格式 */
const EDGE_VOICE_PATTERN = /^[a-z]{2}-[A-Z]{2}-\w+Neural$/;

/** 编辑表单草稿（音色字段按引擎二选一） */
export interface VoiceProfileDraft {
  /** 展示名 */
  label: string;
  /** 档案引擎 */
  engine: VoiceProfileEngine;
  /** edge 音色 */
  edgeVoice: string;
  /** gptsovits 音色 id */
  gptsovitsVoiceId: string;
  /** 语速草稿（空串=跟随入口） */
  rateDraft: string;
  /** 音量（空串=跟随入口） */
  volumeDraft: string;
}

/** 表单入参 */
export interface VoiceProfileFormProps {
  /** 编辑中的档案（null=新建） */
  profile: VoiceProfile | null;
  /** gptsovits 已注册音色选项（列表加载失败为空数组） */
  sovitsOptions: { value: string; label: string }[];
  /** 保存（归一化在父组件收口） */
  onSave: (draft: VoiceProfileDraft) => void;
  /** 取消编辑 */
  onCancel: () => void;
}

/**
 * 音色档案编辑表单
 */
export function VoiceProfileForm({ profile, sovitsOptions, onSave, onCancel }: VoiceProfileFormProps) {
	const { t } = useI18n();
	/** 名称草稿 */
	const [label, setLabel] = useState('');
	/** 引擎草稿 */
	const [engine, setEngine] = useState<VoiceProfileEngine>('edge');
	/** edge 音色草稿 */
	const [edgeVoice, setEdgeVoice] = useState('');
	/** gptsovits 音色草稿 */
	const [sovitsVoiceId, setSovitsVoiceId] = useState('');
	/** 语速草稿 */
	const [rateDraft, setRateDraft] = useState('');
	/** 音量草稿 */
	const [volumeDraft, setVolumeDraft] = useState('');
	/** 校验错误（保存时判定） */
	const [error, setError] = useState('');

	// info 打开/切换编辑对象时按档案初始化草稿
	useEffect(() => {
		setLabel(profile?.label ?? '');
		setEngine(profile?.engine ?? 'edge');
		setEdgeVoice(profile?.edgeVoice ?? '');
		setSovitsVoiceId(profile?.gptsovitsVoiceId ?? '');
		setRateDraft(profile?.rate === null || profile?.rate === undefined ? '' : String(profile.rate));
		setVolumeDraft(profile?.volume === undefined ? '' : String(profile.volume));
		setError('');
	}, [profile]);

	/** 引擎下拉选项 */
	const engineOptions = useMemo(
		() => [
			{ value: 'edge', label: t('settings.general.voiceEngineEdge') },
			{ value: 'gptsovits', label: t('settings.general.voiceEngineGptsovits') },
		],
		[t],
	);
	/** edge 音色下拉选项（内置 + 当前自定义值） */
	const edgeOptions = useMemo(() => {
		const builtin = EDGE_TTS_VOICES.map((item) => ({ value: item.value, label: item.label }));
		if (edgeVoice && !builtin.some((item) => item.value === edgeVoice)) {
			builtin.push({ value: edgeVoice, label: edgeVoice });
		}
		return builtin;
	}, [edgeVoice]);

	/** 保存前校验并回传草稿 */
	const handleSave = useCallback(() => {
		if (!label.trim()) {
			setError(t('settings.general.voiceProfileNameRequired'));
			return;
		}
		if (engine === 'edge' && !EDGE_VOICE_PATTERN.test(edgeVoice.trim())) {
			setError(t('settings.general.voiceProfileEdgeVoiceInvalid'));
			return;
		}
		if (engine === 'gptsovits' && !sovitsVoiceId) {
			setError(t('settings.general.voiceProfileSovitsVoiceRequired'));
			return;
		}
		onSave({
			label: label.trim(),
			engine,
			edgeVoice: edgeVoice.trim(),
			gptsovitsVoiceId: sovitsVoiceId,
			rateDraft,
			volumeDraft,
		});
	}, [engine, edgeVoice, label, onSave, rateDraft, sovitsVoiceId, t, volumeDraft]);

	return (
		<ProfileFormBox>
			<FieldRow>
				<FieldLabel htmlFor="ref-voice-profile-label">{t('settings.general.voiceProfileName')}</FieldLabel>
				<TextInput
					id="ref-voice-profile-label"
					value={label}
					maxLength={40}
					onChange={(e) => setLabel(e.target.value)}
					placeholder={t('settings.general.voiceProfileNamePlaceholder')}
				/>
			</FieldRow>
			<FieldRow>
				<FieldLabel htmlFor="ref-voice-profile-engine">{t('settings.general.voiceProfileEngine')}</FieldLabel>
				<VoidSelect
					id="ref-voice-profile-engine"
					ariaLabel={t('settings.general.voiceProfileEngine')}
					value={engine}
					options={engineOptions}
					onChange={(value) => setEngine(value as VoiceProfileEngine)}
				/>
			</FieldRow>
			{engine === 'edge' ? (
				<FieldRow>
					<FieldLabel htmlFor="ref-voice-profile-edge-voice">{t('settings.general.voiceProfileEdgeVoice')}</FieldLabel>
					<VoidSelect
						id="ref-voice-profile-edge-voice"
						ariaLabel={t('settings.general.voiceProfileEdgeVoice')}
						value={edgeVoice || EDGE_TTS_VOICES[0]?.value || ''}
						options={edgeOptions}
						onChange={setEdgeVoice}
					/>
					<FieldHint>{t('settings.general.voiceProfileEdgeVoiceHint')}</FieldHint>
				</FieldRow>
			) : (
				<FieldRow>
					<FieldLabel htmlFor="ref-voice-profile-sovits-voice">{t('settings.general.voiceProfileSovitsVoice')}</FieldLabel>
					<VoidSelect
						id="ref-voice-profile-sovits-voice"
						ariaLabel={t('settings.general.voiceProfileSovitsVoice')}
						value={sovitsVoiceId}
						options={sovitsOptions}
						onChange={setSovitsVoiceId}
					/>
					<FieldHint>{t('settings.general.voiceProfileSovitsVoiceHint')}</FieldHint>
				</FieldRow>
			)}
			<ActionsRow>
				<FieldRow>
					<FieldLabel htmlFor="ref-voice-profile-rate">{t('settings.general.voiceProfileRate')}</FieldLabel>
					<NumberInput
						id="ref-voice-profile-rate"
						value={rateDraft}
						onChange={(e) => setRateDraft(e.target.value)}
						placeholder={t('settings.general.voiceProfileFollowEntry')}
					/>
				</FieldRow>
				<FieldRow>
					<FieldLabel htmlFor="ref-voice-profile-volume">{t('settings.general.voiceProfileVolume')}</FieldLabel>
					<NumberInput
						id="ref-voice-profile-volume"
						value={volumeDraft}
						onChange={(e) => setVolumeDraft(e.target.value)}
						placeholder={t('settings.general.voiceProfileFollowEntry')}
					/>
				</FieldRow>
			</ActionsRow>
			{error ? <FieldHint role="alert">{error}</FieldHint> : null}
			<ActionsRow>
				<ResetButton type="button" onClick={handleSave}>
					{t('settings.general.voiceProfileSave')}
				</ResetButton>
				<ResetButton type="button" onClick={onCancel}>
					{t('settings.general.voiceProfileCancel')}
				</ResetButton>
			</ActionsRow>
		</ProfileFormBox>
	);
}

