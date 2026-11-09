/**
 * 「桌宠」提示音字段组：开关 + 音量滑杆 + 自定义音频上传/恢复默认音。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { message } from 'antd';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { usePetVoiceStatus } from '../../../apis/petSettings';
import { useI18n } from '../../../i18n';
import {
	GroupTitle,
	ToggleRow,
	ToggleTextCol,
	ToggleLabel,
	FieldHint,
	SliderRow,
	VolumeSlider,
	SliderValue,
	ActionsRow,
	SecondaryButton,
	HiddenFileInput,
} from './generalPetSection.styles';

/** 自定义音频文件大小上限（1MB） */
const SOUND_MAX_BYTES = 1024 * 1024;

/** 提示音字段组入参 */
export interface GeneralPetSoundFieldsProps {
	/** 当前设置快照（容器已保证非空） */
	settings: PetSettings;
	/** 是否存在在途保存请求 */
	saving: boolean;
	/** 当前保存中的字段键（驱动按钮文案） */
	savingKey: string;
	/** 字段补丁持久化（容器下发） */
	persistField: (patch: Partial<PetSettings>, fieldKey: string) => void;
	/** 渲染进程 shell（用于语音能力自检；null 时跳过校验） */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 「桌宠」提示音字段组
 */
export function GeneralPetSoundFields({
	settings,
	saving,
	savingKey,
	persistField,
	shell,
}: GeneralPetSoundFieldsProps) {
	const { t } = useI18n();
	const [soundError, setSoundError] = useState('');
	/** 语音能力自检在途标记（阻止重复点击） */
	const [checkingVoice, setCheckingVoice] = useState(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);
	const [, queryVoiceStatus] = usePetVoiceStatus();
	/** 最新自检函数引用（避免 effect/回调依赖不稳定引用） */
	const queryVoiceStatusRef = useRef(queryVoiceStatus);
	queryVoiceStatusRef.current = queryVoiceStatus;

	/** 提示音开关切换 */
	const handleSoundToggle = useCallback(() => {
		persistField({ soundEnabled: !settings.soundEnabled }, 'soundEnabled');
	}, [settings.soundEnabled, persistField]);

	/** 音量滑杆变更（数值即改即存） */
	const handleVolumeChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const volume = Math.min(100, Math.max(0, Math.round(Number(event.target.value))));
			persistField({ soundVolume: volume }, 'soundVolume');
		},
		[persistField],
	);

	/** 语音播报开关切换（开启前校验本地引擎就绪，未就绪阻止并提示） */
	const handleVoiceAnnounceToggle = useCallback(async () => {
		if (settings.voiceAnnounceEnabled) {
			persistField({ voiceAnnounceEnabled: false }, 'voiceAnnounceEnabled');
			return;
		}
		if (!shell) {
			persistField({ voiceAnnounceEnabled: true }, 'voiceAnnounceEnabled');
			return;
		}
		setCheckingVoice(true);
		try {
			const result = await queryVoiceStatusRef.current({ data: {} });
			const status = result?.data;
			// info 本地引擎但模型未下载：阻止开启并引导用户先下载
			if (status && status.tts.engine === 'local' && !status.tts.ok) {
				message.warning(t('settings.general.petVoiceAnnounceLocalMissing'));
				return;
			}
			persistField({ voiceAnnounceEnabled: true }, 'voiceAnnounceEnabled');
		} catch {
			message.warning(t('settings.general.petVoiceAnnounceCheckFailed'));
		} finally {
			setCheckingVoice(false);
		}
	}, [settings.voiceAnnounceEnabled, persistField, shell, t]);

	/** 语音播报音量变更（独立于提示音） */
	const handleVoiceAnnounceVolumeChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const volume = Math.min(100, Math.max(0, Math.round(Number(event.target.value))));
			persistField({ voiceAnnounceVolume: volume }, 'voiceAnnounceVolume');
		},
		[persistField],
	);

	/** 触发音频文件选择 */
	const handlePickSound = useCallback(() => {
		setSoundError('');
		fileInputRef.current?.click();
	}, []);

	/** 音频文件读取并落盘（≤1MB → FileReader 转 dataURL） */
	const handleSoundFile = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const file = event.target.files?.[0];
			// info 允许重复选择同一文件：每次读取后重置 input 值
			event.target.value = '';
			if (!file) {
				return;
			}
			if (file.size > SOUND_MAX_BYTES) {
				setSoundError(t('settings.general.petSoundTooLarge'));
				return;
			}
			setSoundError('');
			const reader = new FileReader();
			reader.onload = () => {
				const dataUrl = typeof reader.result === 'string' ? reader.result : '';
				if (!dataUrl.startsWith('data:audio/')) {
					setSoundError(t('settings.general.petSoundUploadFailed'));
					return;
				}
				persistField({ soundDataUrl: dataUrl }, 'soundDataUrl');
			};
			reader.onerror = () => {
				setSoundError(t('settings.general.petSoundUploadFailed'));
			};
			reader.readAsDataURL(file);
		},
		[persistField, t],
	);

	/** 清空自定义音频（恢复内置合成音） */
	const handleResetSound = useCallback(() => {
		setSoundError('');
		persistField({ soundDataUrl: '' }, 'soundDataUrl');
	}, [persistField]);

	/** 音频按钮文案（保存中显示进度提示；有自定义音频时为恢复默认音） */
	const soundActionText = useMemo(() => {
		if (saving && savingKey === 'soundDataUrl') {
			return t('settings.general.petSoundSaving');
		}
		return settings.soundDataUrl
			? t('settings.general.petSoundReset')
			: t('settings.general.petSoundUploadButton');
	}, [saving, savingKey, settings.soundDataUrl, t]);

	return (
		<>
			<GroupTitle>{t('settings.general.petSoundGroup')}</GroupTitle>
			<ToggleRow>
				<ToggleTextCol>
					<ToggleLabel>{t('settings.general.petSoundToggle')}</ToggleLabel>
					<FieldHint>{t('settings.general.petSoundToggleHint')}</FieldHint>
				</ToggleTextCol>
				<button
					type="button"
					className={`ref-settings-toggle ${settings.soundEnabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={settings.soundEnabled}
					aria-label={t('settings.general.petSoundToggle')}
					disabled={saving}
					onClick={handleSoundToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</ToggleRow>
			{settings.soundEnabled ? (
				<>
					<SliderRow>
						<ToggleLabel>{t('settings.general.petSoundVolume')}</ToggleLabel>
						<VolumeSlider
							type="range"
							min={0}
							max={100}
							step={1}
							value={settings.soundVolume}
							aria-label={t('settings.general.petSoundVolume')}
							disabled={saving}
							onChange={handleVolumeChange}
						/>
						<SliderValue>{settings.soundVolume}</SliderValue>
					</SliderRow>
					<ActionsRow>
						<ToggleLabel>{t('settings.general.petSoundUpload')}</ToggleLabel>
						<SecondaryButton
							type="button"
							disabled={saving}
							onClick={settings.soundDataUrl ? handleResetSound : handlePickSound}
						>
							{soundActionText}
						</SecondaryButton>
						<HiddenFileInput
							ref={fileInputRef}
							type="file"
							accept="audio/*"
							onChange={handleSoundFile}
						/>
					</ActionsRow>
					<FieldHint>{t('settings.general.petSoundUploadHint')}</FieldHint>
					{soundError ? <FieldHint>{soundError}</FieldHint> : null}
				</>
			) : null}

			<GroupTitle>{t('settings.general.petVoiceAnnounceGroup')}</GroupTitle>
			<ToggleRow>
				<ToggleTextCol>
					<ToggleLabel>{t('settings.general.petVoiceAnnounceToggle')}</ToggleLabel>
					<FieldHint>{t('settings.general.petVoiceAnnounceToggleHint')}</FieldHint>
				</ToggleTextCol>
				<button
					type="button"
					className={`ref-settings-toggle ${settings.voiceAnnounceEnabled ? 'is-on' : ''}`}
					role="switch"
					aria-checked={settings.voiceAnnounceEnabled}
					aria-label={t('settings.general.petVoiceAnnounceToggle')}
					aria-busy={checkingVoice}
					disabled={saving || checkingVoice}
					onClick={() => void handleVoiceAnnounceToggle()}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</ToggleRow>
			{settings.voiceAnnounceEnabled ? (
				<SliderRow>
					<ToggleLabel>{t('settings.general.petVoiceAnnounceVolume')}</ToggleLabel>
					<VolumeSlider
						type="range"
						min={0}
						max={100}
						step={1}
						value={settings.voiceAnnounceVolume}
						aria-label={t('settings.general.petVoiceAnnounceVolume')}
						disabled={saving}
						onChange={handleVoiceAnnounceVolumeChange}
					/>
					<SliderValue>{settings.voiceAnnounceVolume}</SliderValue>
				</SliderRow>
			) : null}
		</>
	);
}
