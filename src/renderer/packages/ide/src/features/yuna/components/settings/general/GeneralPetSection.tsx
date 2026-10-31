/**
 * 通用面板「桌宠」区块容器：状态加载 + 即改即存 + 区块组装。
 *
 * 读写链：本组件 → useRequest → /ide/pet-settings/rpc → petSettingsStore
 * → 主进程推送快照到桌宠窗口即时生效。
 */

import { useCallback, useEffect, useState } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useGetPetSettings, useUpdatePetSettings } from '../../../apis/petSettings';
import { useI18n } from '../../../i18n';
import { Section, SectionTitle, CardDesc, ToggleRow, ToggleTextCol, ToggleLabel, FieldHint } from './generalPetSection.styles';
import { GeneralPetSoundFields } from './GeneralPetSoundFields';
import { GeneralPetBehaviorFields } from './GeneralPetBehaviorFields';
import { GeneralPetPricingFields } from './GeneralPetPricingFields';
import { GeneralPetPeakFields } from './GeneralPetPeakFields';

/** 桌宠区块入参（与同目录区块一致的签名） */
interface GeneralPetSectionProps {
	/** 渲染进程 shell（本区块走 nodeServer 通道，仅保持签名兼容） */
	shell: NonNullable<Window['yunaShell']> | null;
}

/**
 * 通用面板「桌宠」区块
 */
export function GeneralPetSection(_props: GeneralPetSectionProps) {
	const { t } = useI18n();
	const [settings, setSettings] = useState<PetSettings | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [savingKey, setSavingKey] = useState('');
	const [, getPetSettings] = useGetPetSettings();
	const [updateResult, updatePetSettings] = useUpdatePetSettings();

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
			<Section className="ref-pet-section">
				<SectionTitle>{t('settings.general.petTitle')}</SectionTitle>
				{loadFailed ? <FieldHint>{t('settings.general.petLoadFailed')}</FieldHint> : null}
			</Section>
		);
	}

	/** 提示音字段组共享入参 */
	const soundProps = { settings, saving, savingKey, persistField };

	/** 行为字段组共享入参 */
	const behaviorProps = { settings, saving, makeToggleHandler, persistField };

	return (
		<Section className="ref-pet-section">
			<SectionTitle>{t('settings.general.petTitle')}</SectionTitle>
			<CardDesc>{t('settings.general.petLead')}</CardDesc>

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

			<GeneralPetSoundFields {...soundProps} />

			<GeneralPetBehaviorFields {...behaviorProps} />

			<GeneralPetPricingFields settings={settings} saving={saving} persistField={persistField} />

			<GeneralPetPeakFields settings={settings} saving={saving} persistField={persistField} />
		</Section>
	);
}
