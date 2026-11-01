/**
 * 模型设置页「模型计价」tab：桌宠价目表与峰谷计价配置。
 *
 * 计价数据服务于桌宠用量看板与费用气泡；配置归属模型域（与具体模型对应），
 * 读写链：本组件 → /ide/pet-settings/rpc → petSettingsStore。
 */

import { useCallback, useEffect, useState } from 'react';
import type { PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useGetPetSettings, useUpdatePetSettings } from '../../../apis/petSettings';
import { useI18n } from '../../../i18n';
import { Section, SectionTitle, CardDesc, FieldHint } from '../general/generalPetSection.styles';
import { GeneralPetPricingFields } from '../general/GeneralPetPricingFields';
import { GeneralPetPeakFields } from '../general/GeneralPetPeakFields';

/**
 * 模型计价 tab 内容
 */
export function ModelPricingContent() {
	const { t } = useI18n();
	const [settings, setSettings] = useState<PetSettings | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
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

	/** 更新字段补丁（即改即存；请求期间防重复提交；fieldKey 供子组件 loading 粒度，本面板用全局 saving） */
	const persistField = useCallback(
		(patch: Partial<PetSettings>, _fieldKey: string) => {
			if (saving) {
				return;
			}
			updatePetSettings({ data: { action: 'update', patch } })
				.then((response) => {
					if (response.data?.ok && response.data.settings?.settings) {
						setSettings(response.data.settings.settings);
					}
				})
				.catch(() => undefined)
				.finally(() => undefined);
		},
		[saving, updatePetSettings],
	);

	// info 设置未加载完成前仅渲染骨架区块，避免空值抖动
	if (!settings) {
		return (
			<Section className="ref-model-pricing-section">
				<SectionTitle>{t('settings.models.pricingTitle')}</SectionTitle>
				{loadFailed ? <FieldHint>{t('settings.general.petLoadFailed')}</FieldHint> : null}
			</Section>
		);
	}

	return (
		<Section className="ref-model-pricing-section">
			<SectionTitle>{t('settings.models.pricingTitle')}</SectionTitle>
			<CardDesc>{t('settings.models.pricingLead')}</CardDesc>

			<GeneralPetPricingFields settings={settings} saving={saving} persistField={persistField} />

			<GeneralPetPeakFields settings={settings} saving={saving} persistField={persistField} />
		</Section>
	);
}
