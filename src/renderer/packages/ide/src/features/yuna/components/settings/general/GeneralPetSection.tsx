/**
 * 桌宠设置面板容器：状态加载 + 即改即存 + 功能分区卡片组装。
 *
 * 读写链：本组件 → useRequest → /ide/pet-settings/rpc → petSettingsStore
 * → 主进程推送快照到桌宠窗口即时生效。
 * 分区由字段组组件自带卡片边界（PetBlock）：基础 / 提示音 / 语音播报 / 气泡提醒 / 外观行为。
 */

import { useCallback, useEffect, useState } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useGetPetSettings, useUpdatePetSettings } from '../../../apis/petSettings';
import { useModelsSettingsDomain } from '../settingsDomains';
import { useI18n } from '../../../i18n';
import {
	SettingsSection,
	SectionTitle,
	CardDesc,
	PetBlock,
	PetBlockTitle,
	PetBlockDesc,
	ToggleRow,
	ToggleTextCol,
	ToggleLabel,
	FieldHint,
} from './generalPetSection.styles';
import { GeneralPetSoundFields } from './GeneralPetSoundFields';
import { GeneralPetBehaviorFields } from './GeneralPetBehaviorFields';
import { GeneralPetPhysicsFields } from './GeneralPetPhysicsFields';
import { GeneralPetAiFields } from './GeneralPetAiFields';
import { GeneralPetRhythmFields } from './GeneralPetRhythmFields';
import { GeneralPetInstancesFields } from './GeneralPetInstancesFields';

/** 桌宠设置面板入参 */
interface GeneralPetSectionProps {
	/** 渲染进程 shell（本面板走 nodeServer 通道，仅保持签名兼容） */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 桌宠设置面板
 */
export function GeneralPetSection(props: GeneralPetSectionProps) {
	const { t } = useI18n();
	const [settings, setSettings] = useState<PetSettings | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	/** 已扫描素材包根目录名（多实例 packRoot 选项数据源） */
	const [packRoots, setPackRoots] = useState<string[]>([]);
	const [savingKey, setSavingKey] = useState('');
	const [, getPetSettings] = useGetPetSettings();
	const [updateResult, updatePetSettings] = useUpdatePetSettings();
	// info 模型域切片：AI 双模型下拉的数据源（与模型设置页同一份目录）
	const modelsDomain = useModelsSettingsDomain();

	// info 任一 update 请求在途（全局 loading/防重复提交）
	const saving = updateResult.loading;

	// info 挂载时读取设置快照回显
	useEffect(() => {
		let cancelled = false;
		getPetSettings()
			.then((response) => {
				if (cancelled) {
					return;
				}
				const next = response.data?.settings?.settings;
				if (response.data?.ok && next) {
					setSettings(next);
					// info 皮肤包列表随快照回传：取 root 名作为实例素材包选项
					const packs = response.data.packs ?? [];
					setPackRoots(packs.map((pack) => pack.root));
				} else {
					setLoadFailed(true);
				}
			})
			.catch(() => {
				if (!cancelled) {
					setLoadFailed(true);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [getPetSettings]);

	/** 更新字段补丁（即改即存；请求期间防重复提交） */
	const persistField = useCallback(
		(patch: Partial<PetSettings>, fieldKey: string) => {
			if (saving) {
				return;
			}
			setSavingKey(fieldKey);
			updatePetSettings({ data: { action: 'update', patch } })
				.then((response) => {
					if (response.data?.ok && response.data.settings?.settings) {
						setSettings(response.data.settings.settings);
					}
				})
				.catch(() => undefined)
				.finally(() => {
					setSavingKey('');
				});
		},
		[saving, updatePetSettings],
	);

	/** 布尔字段切换处理器（开关行通用） */
	const makeToggleHandler = useCallback(
		(key: keyof PetSettings) => () => {
			if (!settings) {
				return;
			}
			const current = settings[key] === true;
			persistField({ [key]: !current } as Partial<PetSettings>, key);
		},
		[settings, persistField],
	);

	// info 设置未加载完成前仅渲染骨架区块，避免空值抖动
	if (!settings) {
		return (
			<SettingsSection className="ref-pet-section">
				<SectionTitle>{t('settings.general.petTitle')}</SectionTitle>
				{loadFailed ? (
					<FieldHint>{t('settings.general.petLoadFailed')}</FieldHint>
				) : (
					<FieldHint>{t('common.loading')}</FieldHint>
				)}
			</SettingsSection>
		);
	}

	/** 提示音/播报字段组共享入参 */
	const soundProps = { settings, saving, savingKey, persistField, shell: props.shell };

	/** 气泡/提醒/外观/行为字段组共享入参 */
	const behaviorProps = { settings, saving, makeToggleHandler, persistField };

	return (
		<SettingsSection className="ref-pet-section">
			<SectionTitle>{t('settings.general.petTitle')}</SectionTitle>
			<CardDesc>{t('settings.general.petLead')}</CardDesc>

			<PetBlock>
				<PetBlockTitle>{t('settings.general.petBlockBase')}</PetBlockTitle>
				<PetBlockDesc>{t('settings.general.petBlockBaseDesc')}</PetBlockDesc>
				<ToggleRow>
					<ToggleTextCol>
						<ToggleLabel>{t('settings.general.petEnabled')}</ToggleLabel>
						<FieldHint>{t('settings.general.petEnabledHint')}</FieldHint>
					</ToggleTextCol>
					<button
						type="button"
						className={`ref-settings-toggle ${settings.enabled ? 'is-on' : ''}`}
						role="switch"
						aria-checked={settings.enabled}
						aria-label={t('settings.general.petEnabled')}
						disabled={saving}
						onClick={makeToggleHandler('enabled')}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</ToggleRow>
			</PetBlock>

			<GeneralPetSoundFields {...soundProps} />

			<GeneralPetBehaviorFields {...behaviorProps} />

			<GeneralPetAiFields
				settings={settings}
				saving={saving}
				persistField={persistField}
				modelProviders={modelsDomain.modelProviders}
				modelEntries={modelsDomain.modelEntries}
			/>

			<GeneralPetPhysicsFields settings={settings} saving={saving} persistField={persistField} />

			<GeneralPetRhythmFields
				settings={settings}
				saving={saving}
				makeToggleHandler={makeToggleHandler}
				persistField={persistField}
			/>

			<GeneralPetInstancesFields
				settings={settings}
				saving={saving}
				persistField={persistField}
				packRoots={packRoots}
			/>
		</SettingsSection>
	);
}
