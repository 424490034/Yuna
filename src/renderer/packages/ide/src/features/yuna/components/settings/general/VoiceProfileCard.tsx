/** 音色档案管理卡（列表 + 新增/编辑/删除/试听；编辑表单在独立抽屉中展开） */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
	type TtsEntryId,
	type VoiceProfile,
} from '../../../../../../../../../shared/ide/voiceTtsSettings';
import { useGptSovitsAction } from '../../../apis/gptsovits';
import { useI18n } from '../../../i18n';
import { settingsOverlayConfirm, SettingsOverlayDrawer } from '../SettingsOverlayShells';
import {
	CardDesc,
	EngineBadge,
	OverrideList,
	ProfileRow,
	ProfileRowActions,
	ProfileRowText,
	ProfileRowTitle,
	ProfileVoiceLabel,
	ResetButton,
	Section,
	SectionTitle,
} from './generalVoiceSection.styles';
import { VoiceProfileForm, type VoiceProfileDraft } from './VoiceProfileForm';

/** 入口标识 → i18n 标题键（绑定展示用） */
const ENTRY_TITLE_KEY: Record<TtsEntryId, string> = {
	readAloud: 'settings.general.ttsOverrideReadAloud',
	pet: 'settings.general.ttsOverridePet',
	onebot: 'settings.general.ttsOverrideOnebot',
};

/** gptsovits 音色列表响应（仅取 voices） */
interface SovitsVoiceListResponse {
	voices?: { id: string; label?: string }[];
}

/** gptsovits 动作响应形状 */
interface GptSovitsActionBody {
	ok?: boolean;
	data?: unknown;
	error?: string;
}

/** 卡片入参 */
export interface VoiceProfileCardProps {
	/** 音色档案列表 */
	profiles: VoiceProfile[];
	/** 入口绑定表 */
	bindings: Partial<Record<TtsEntryId, string>>;
	/** 提交档案列表变更 */
	onProfilesChange: (profiles: VoiceProfile[]) => void;
	/** 提交入口绑定变更（空串=清除绑定） */
	onBindingChange: (entry: TtsEntryId, profileId: string) => void;
}

/**
 * 音色档案管理卡
 */
export function VoiceProfileCard({ profiles, bindings, onProfilesChange, onBindingChange }: VoiceProfileCardProps) {
	const { t } = useI18n();
	/** 编辑中的档案 id（'new'=新建；null=未编辑） */
	const [editingId, setEditingId] = useState<string | null>(null);
	/** 试听中的档案 id（loading 态） */
	const [previewingId, setPreviewingId] = useState<string | null>(null);
	/** gptsovits 已注册音色选项 */
	const [sovitsOptions, setSovitsOptions] = useState<{ value: string; label: string }[]>([]);
	/** gptsovits 动作请求 */
	const [, requestGptSovits] = useGptSovitsAction();
	/** 请求函数最新引用（effect 不依赖其重建） */
	const requestRef = useRef(requestGptSovits);
	requestRef.current = requestGptSovits;
	/** 全部入口标识 */
	const entryIds = useMemo(() => Object.keys(ENTRY_TITLE_KEY) as TtsEntryId[], []);

	// info 打开编辑表单时拉取 gptsovits 音色列表（失败静默：下拉为空，内置档案仍可用）
	useEffect(() => {
		if (editingId === null) {
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const response = await requestRef.current({ data: { action: 'voices-list' } });
				const body = response.data as GptSovitsActionBody | undefined;
				const list = (body?.data ?? null) as SovitsVoiceListResponse | null;
				if (!cancelled) {
					setSovitsOptions((list?.voices ?? []).map((voice) => ({ value: voice.id, label: voice.label || voice.id })));
				}
			} catch {
				if (!cancelled) {
					setSovitsOptions([]);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [editingId]);

	/** 正在编辑的档案对象 */
	const editingProfile = useMemo(
		() => (editingId && editingId !== 'new' ? profiles.find((item) => item.id === editingId) ?? null : null),
		[editingId, profiles],
	);

	/** 生成新档案 id（vp- 前缀 + 随机串） */
	const makeProfileId = useCallback(() => `vp-${Math.random().toString(36).slice(2, 10)}`, []);

	/** 表单保存：新建或更新（语速/音量归一化在此收口） */
	const handleSave = useCallback(
		(draft: VoiceProfileDraft) => {
			const rate = draft.rateDraft.trim() === '' ? undefined : Number(draft.rateDraft);
			const volume = draft.volumeDraft.trim() === '' ? undefined : Math.round(Number(draft.volumeDraft));
			const next: VoiceProfile = {
				id: editingId && editingId !== 'new' ? editingId : makeProfileId(),
				label: draft.label,
				engine: draft.engine,
				...(draft.engine === 'edge' ? { edgeVoice: draft.edgeVoice } : { gptsovitsVoiceId: draft.gptsovitsVoiceId }),
				...(rate !== undefined && Number.isFinite(rate) ? { rate } : {}),
				...(volume !== undefined && Number.isFinite(volume) ? { volume: Math.min(100, Math.max(0, volume)) } : {}),
			};
			if (editingId && editingId !== 'new') {
				onProfilesChange(profiles.map((item) => (item.id === editingId ? next : item)));
			} else {
				onProfilesChange([...profiles, next]);
			}
			setEditingId(null);
		},
		[editingId, makeProfileId, onProfilesChange, profiles],
	);

	/** 删除档案（联动剔除该档案的全部入口绑定） */
	const handleRemove = useCallback(
		(id: string) => {
			onProfilesChange(profiles.filter((item) => item.id !== id));
			for (const entry of entryIds) {
				if (bindings[entry] === id) {
					onBindingChange(entry, '');
				}
			}
			if (editingId === id) {
				setEditingId(null);
			}
		},
		[bindings, editingId, entryIds, onBindingChange, onProfilesChange, profiles],
	);

	/** 删除前二次确认（删除会联动剔除该档案的入口绑定） */
	const handleRemoveRequest = useCallback(
		(profile: VoiceProfile) => {
			settingsOverlayConfirm({
				title: t('settings.general.voiceProfileRemove'),
				content: profile.label,
				danger: true,
				onOk: () => handleRemove(profile.id),
			});
		},
		[handleRemove, t],
	);

	/** 试听（请求期锁定全部试听按钮，防并发播放） */
	const handlePreview = useCallback(
		(profile: VoiceProfile) => {
			if (previewingId) {
				return;
			}
			setPreviewingId(profile.id);
			void (async () => {
				try {
					const response = await requestRef.current({
						data: {
							action: 'voice-profile-preview',
							payload: {
								engine: profile.engine,
								edgeVoice: profile.edgeVoice,
								gptsovitsVoiceId: profile.gptsovitsVoiceId,
								rate: profile.rate,
								volume: profile.volume,
							},
						},
					});
					const body = response.data as GptSovitsActionBody | undefined;
					if (body && body.ok === false) {
						message.error(body.error ?? t('settings.general.voiceProfilePreviewFailed'));
					}
				} catch {
					message.error(t('settings.general.voiceProfilePreviewFailed'));
				} finally {
					setPreviewingId(null);
				}
			})();
		},
		[previewingId, t],
	);

	return (
		<Section className="ref-voice-section ref-voice-profile-section">
			<SectionTitle>{t('settings.general.voiceProfileTitle')}</SectionTitle>
			<CardDesc>{t('settings.general.voiceProfileLead')}</CardDesc>
			<OverrideList>
				{profiles.map((profile) => (
					<ProfileRow key={profile.id}>
						<ProfileRowText>
							<ProfileRowTitle>
								{profile.label}
								<EngineBadge>{profile.engine === 'edge' ? 'Edge' : 'GPT-SoVITS'}</EngineBadge>
							</ProfileRowTitle>
							<ProfileVoiceLabel>
								{profile.engine === 'edge' ? profile.edgeVoice : profile.gptsovitsVoiceId}
								{profile.rate !== undefined ? ` · ${t('settings.general.voiceRateShort')} ${profile.rate}` : ''}
								{profile.volume !== undefined ? ` · ${t('settings.general.voiceVolumeShort')} ${profile.volume}` : ''}
							</ProfileVoiceLabel>
							{(() => {
								/** 绑定该档案的入口名列表 */
								const boundEntries = entryIds.filter((entry) => bindings[entry] === profile.id);
								if (boundEntries.length === 0) {
									return null;
								}
								return (
									<ProfileVoiceLabel>
										{`${t('settings.general.voiceProfileBoundTo')} ${boundEntries.map((entry) => t(ENTRY_TITLE_KEY[entry])).join('、')}`}
									</ProfileVoiceLabel>
								);
							})()}
						</ProfileRowText>
						<ProfileRowActions>
							<PreviewButton
								busy={previewingId === profile.id}
								locked={previewingId !== null}
								label={t('settings.general.voiceProfilePreview')}
								busyLabel={t('settings.general.voiceProfilePreviewing')}
								onClick={() => handlePreview(profile)}
							/>
							<ResetButton type="button" onClick={() => setEditingId(editingId === profile.id ? null : profile.id)}>
								{t('settings.general.voiceProfileEdit')}
							</ResetButton>
							<ResetButton type="button" onClick={() => handleRemoveRequest(profile)}>
								{t('settings.general.voiceProfileRemove')}
							</ResetButton>
						</ProfileRowActions>
					</ProfileRow>
				))}
				<div>
					<ResetButton type="button" onClick={() => setEditingId('new')}>
						{t('settings.general.voiceProfileAdd')}
					</ResetButton>
				</div>
			</OverrideList>

			{editingId !== null ? (
				<SettingsOverlayDrawer
					open
					title={editingId === 'new' ? t('settings.general.voiceProfileAdd') : t('settings.general.voiceProfileEdit')}
					width={480}
					onClose={() => setEditingId(null)}
				>
					<VoiceProfileForm
						profile={editingProfile}
						sovitsOptions={sovitsOptions}
						onSave={handleSave}
						onCancel={() => setEditingId(null)}
					/>
				</SettingsOverlayDrawer>
			) : null}
		</Section>
	);
}

/** 试听按钮（busy 显示进行中文案并禁用，满足请求期强制 loading 规则） */
function PreviewButton({ busy, locked, label, busyLabel, onClick }: {
	busy: boolean;
	locked: boolean;
	label: string;
	busyLabel: string;
	onClick: () => void;
}) {
	return (
		<ResetButton type="button" disabled={locked} onClick={onClick}>
			{busy ? busyLabel : label}
		</ResetButton>
	);
}
