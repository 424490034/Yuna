/**
 * 模型设置页「模型计价」tab：按模型配置单价、加价与单模型峰谷。
 * 读写链：本组件 → /ide/pet-settings/rpc → petSettingsStore。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { message } from 'antd';
import type { PetModelPrice, PetSettings } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import { useGetPetSettings, useUpdatePetSettings } from '../../../apis/petSettings';
import { PRICING_CHANGED_EVENT } from '../../../hooks/usePricingCurrency';
import { useI18n } from '../../../i18n';
import { Section, SectionTitle, CardDesc, FieldHint } from '../general/generalPetSection.styles';
import { ModelPricingGrid } from './ModelPricingGrid';
import { ModelPricingCurrencyBar } from './ModelPricingCurrencyBar';
import { CostDashboardPanel } from '../cost/CostDashboardPanel';
import type { UsagePeriod } from '../../../../../../../../../shared/ide/usagePeriod';
import { ModelPricingDrawer } from './ModelPricingDrawer';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';

type Props = {
	/** 提供商目录（抽屉选择数据源） */
	modelProviders: UserLlmProvider[];
	/** 模型条目目录（抽屉选择数据源） */
	modelEntries: UserModelEntry[];
};

/** 模型计价 tab 内容 */
export function ModelPricingContent({ modelProviders, modelEntries }: Props) {
	const { t } = useI18n();
	const [settings, setSettings] = useState<PetSettings | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [editingIndex, setEditingIndex] = useState<number | null>(null);
	/** 消耗统计区间（默认自然月） */
	const [costPeriod, setCostPeriod] = useState<UsagePeriod>('month');
	const [, getPetSettings] = useGetPetSettings();
	const [updateResult, updatePetSettings] = useUpdatePetSettings();

	// info 任一 update 请求在途（全局 loading/防重复提交）
	const saving = updateResult.loading;
	// info 稳定价目数组引用，避免整页重渲染时回调依赖抖动
	const pricing = useMemo(() => settings?.pricing ?? [], [settings?.pricing]);
	const editing = editingIndex != null ? pricing[editingIndex] ?? null : null;

	// info 挂载时读取设置快照回填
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

	/** 保存整张价目表（请求期间防重复提交；成功后回填快照并关闭抽屉） */
	const savePricing = useCallback(
		async (next: PetModelPrice[]) => {
			if (saving) {
				return;
			}
			try {
				const response = await updatePetSettings({ data: { action: 'update', patch: { pricing: next } } });
				if (response.data?.ok && response.data.settings?.settings) {
					setSettings(response.data.settings.settings);
					window.dispatchEvent(new Event(PRICING_CHANGED_EVENT));
					setDrawerOpen(false);
					setEditingIndex(null);
				}
			} catch {
				/* 失败保留抽屉，用户可重试 */
			}
		},
		[saving, updatePetSettings]
	);

	/** 保存全局币种与汇率（成功后回填快照） */
	const saveCurrency = useCallback(
		async (patch: { pricingCurrency: 'USD' | 'CNY'; usdToCny: number }) => {
			if (saving) {
				return;
			}
			try {
				const response = await updatePetSettings({ data: { action: 'update', patch } });
				if (response.data?.ok && response.data.settings?.settings) {
					setSettings(response.data.settings.settings);
					window.dispatchEvent(new Event(PRICING_CHANGED_EVENT));
				} else {
					message.error(t('settings.models.pricing.rateSaveFailed'));
				}
			} catch {
				message.error(t('settings.models.pricing.rateSaveFailed'));
			}
		},
		[saving, updatePetSettings, t]
	);

	/** 新建入口 */
	const handleAdd = useCallback(() => {
		setEditingIndex(null);
		setDrawerOpen(true);
	}, []);

	/** 编辑入口 */
	const handleEdit = useCallback((index: number) => {
		setEditingIndex(index);
		setDrawerOpen(true);
	}, []);

	/** 关闭抽屉并清空编辑目标（避免下次新建误带上次编辑项） */
	const handleCancel = useCallback(() => {
		setDrawerOpen(false);
		setEditingIndex(null);
	}, []);

	/** 提交抽屉：同 provider+模型已存在时覆盖，否则追加 */
	const handleSubmit = useCallback(
		(price: PetModelPrice) => {
			const next = [...pricing];
			const duplicateIndex = next.findIndex(
				(item) => item.providerId === price.providerId && item.modelId === price.modelId
			);
			if (editingIndex != null) {
				next.splice(editingIndex, 1);
				const after = next.findIndex(
					(item) => item.providerId === price.providerId && item.modelId === price.modelId
				);
				if (after >= 0) {
					next.splice(after, 1);
				}
				next.splice(editingIndex, 0, price);
			} else if (duplicateIndex >= 0) {
				next.splice(duplicateIndex, 1, price);
			} else {
				next.push(price);
			}
			void savePricing(next);
		},
		[pricing, editingIndex, savePricing]
	);

	/** 删除当前编辑项（二次确认后提交） */
	const handleDelete = useCallback(() => {
		if (editingIndex == null) {
			return;
		}
		const target = pricing[editingIndex];
		settingsOverlayConfirm({
			title: t('settings.models.pricing.delete'),
			content: target ? `${target.providerId} / ${target.modelId}` : undefined,
			danger: true,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			onOk: () => {
				void savePricing(pricing.filter((_, index) => index !== editingIndex));
			},
		});
	}, [editingIndex, pricing, savePricing, t]);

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
			<ModelPricingCurrencyBar
				currency={settings.pricingCurrency}
				usdToCny={settings.usdToCny}
				saving={saving}
				onSave={saveCurrency}
			/>
			<ModelPricingGrid pricing={pricing} onAdd={handleAdd} onEdit={handleEdit} />
			<CostDashboardPanel
				period={costPeriod}
				onPeriodChange={setCostPeriod}
				collapsible
				modelEntries={modelEntries}
				modelProviders={modelProviders}
			/>
			<ModelPricingDrawer
				open={drawerOpen}
				initial={editing}
				providers={modelProviders}
				entries={modelEntries}
				saving={saving}
				rateConfigured={settings.usdToCny > 0}
				onCancel={handleCancel}
				onSubmit={handleSubmit}
				onDelete={editingIndex != null ? handleDelete : undefined}
			/>
		</Section>
	);
}
