/**
 * 「桌宠」提示音字段组：开关 + 音量滑杆 + 自定义音频上传/恢复默认音。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useI18n } from '../../../i18n';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { PetVoiceAnnounceSwitches } from './PetVoiceAnnounceSwitches';
import {
	PetBlock,
	PetBlockTitle,
	PetBlockDesc,
	ToggleRow,
	ToggleTextCol,
	ToggleLabel,
	FieldHint,
	FieldRow,
	SliderRow,
	VolumeSlider,
	SliderValue,
	ActionsRow,
	SecondaryButton,
	HiddenFileInput,
	PriorityRow,
	PriorityOption,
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
}: GeneralPetSoundFieldsProps) {
	const { t } = useI18n();
	const [soundError, setSoundError] = useState('');
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	/** 提示音开关切换 */
	const handleSoundToggle = useCallback(() => {
		persistField({ soundEnabled: !settings.soundEnabled }, 'soundEnabled');
	}, [settings.soundEnabled, persistField]);

	/** 点击音效开关切换（点击桌宠本体时的内置鸭子音） */
	const handleClickSoundToggle = useCallback(() => {
		persistField(
			{ clickSoundEnabled: settings.clickSoundEnabled !== false ? false : true },
			'clickSoundEnabled',
		);
	}, [settings.clickSoundEnabled, persistField]);

	/** 音量滑杆变更（数值即改即存） */
	const handleVolumeChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			const volume = Math.min(100, Math.max(0, Math.round(Number(event.target.value))));
			persistField({ soundVolume: volume }, 'soundVolume');
		},
		[persistField],
	);

	/** 语音播报开关切换（不因本地模型未就绪而阻止，播放时自动回退） */
	const handleVoiceAnnounceToggle = useCallback(() => {
		persistField(
			{ voiceAnnounceEnabled: !settings.voiceAnnounceEnabled },
			'voiceAnnounceEnabled',
		);
	}, [settings.voiceAnnounceEnabled, persistField]);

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

	/** 清空自定义音频（恢复内置合成音）：会丢失已上传音频，先二次确认 */
	const handleResetSound = useCallback(() => {
		settingsOverlayConfirm({
			title: t('settings.general.petSoundReset'),
			danger: true,
			onOk: () => {
				setSoundError('');
				persistField({ soundDataUrl: '' }, 'soundDataUrl');
			},
		});
	}, [persistField, t]);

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
			<PetBlock>
				<PetBlockTitle>{t('settings.general.petSoundGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petSoundGroupDesc')}</PetBlockDesc>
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
				<ToggleRow>
					<ToggleTextCol>
						<ToggleLabel>{t('settings.general.petClickSoundToggle')}</ToggleLabel>
						<FieldHint>{t('settings.general.petClickSoundToggleHint')}</FieldHint>
					</ToggleTextCol>
					<button
						type="button"
						className={`ref-settings-toggle ${settings.clickSoundEnabled !== false ? 'is-on' : ''}`}
						role="switch"
						aria-checked={settings.clickSoundEnabled !== false}
						aria-label={t('settings.general.petClickSoundToggle')}
						disabled={saving}
						onClick={handleClickSoundToggle}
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
			</PetBlock>

			<PetBlock>
				<PetBlockTitle>{t('settings.general.petVoiceAnnounceGroup')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petVoiceAnnounceGroupDesc')}</PetBlockDesc>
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
					disabled={saving}
					onClick={handleVoiceAnnounceToggle}
				>
					<span className="ref-settings-toggle-knob" />
				</button>
			</ToggleRow>
			{settings.voiceAnnounceEnabled ? (
				<>
					<FieldRow>
						<ToggleLabel>{t('settings.general.petVoicePriority')}</ToggleLabel>
						<PriorityRow>
							<PriorityOption
								type="button"
								$active={settings.voiceAnnounceSourcePriority !== 'tts'}
								aria-pressed={settings.voiceAnnounceSourcePriority !== 'tts'}
								disabled={saving}
								onClick={() =>
									persistField(
										{ voiceAnnounceSourcePriority: 'cue' },
										'voiceAnnounceSourcePriority',
									)
								}
							>
								{t('settings.general.petVoicePriorityCue')}
							</PriorityOption>
							<PriorityOption
								type="button"
								$active={settings.voiceAnnounceSourcePriority === 'tts'}
								aria-pressed={settings.voiceAnnounceSourcePriority === 'tts'}
								disabled={saving}
								onClick={() =>
									persistField(
										{ voiceAnnounceSourcePriority: 'tts' },
										'voiceAnnounceSourcePriority',
									)
								}
							>
								{t('settings.general.petVoicePriorityTts')}
							</PriorityOption>
						</PriorityRow>
						<FieldHint>
							{settings.voiceAnnounceSourcePriority === 'tts'
								? t('settings.general.petVoicePriorityTtsHint')
								: t('settings.general.petVoicePriorityCueHint')}
						</FieldHint>
					</FieldRow>
				<PetVoiceAnnounceSwitches
					settings={settings}
					saving={saving}
					persistField={persistField}
				/>
			</>
			) : null}
			</PetBlock>
		</>
	);
}
