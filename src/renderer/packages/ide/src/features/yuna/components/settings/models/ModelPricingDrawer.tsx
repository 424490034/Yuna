/** 模型计价配置抽屉：provider + 模型、加价、单模型峰谷统一编辑 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Button, Drawer, Form, InputNumber, Select, Switch } from 'antd';
import type { PetModelPrice } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import {
	normalizeProviderKey,
	priceCurrencySymbol,
	type PriceCurrency,
} from '../../../../../../../../../shared/ide/petPricing';
import { useI18n } from '../../../i18n';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import {
	CUSTOM_MODEL_VALUE_PREFIX,
	buildFormValues,
	buildPriceFromForm,
	modelsOfProvider,
	type ModelPricingFormValues,
} from './modelPricingForm';
import { ModelPricingPeakFields } from './ModelPricingPeakFields';

type Props = {
	/** 是否打开 */
	open: boolean;
	/** 编辑中的价目（空=新建） */
	initial: PetModelPrice | null;
	/** 提供商目录 */
	providers: UserLlmProvider[];
	/** 模型条目目录 */
	entries: UserModelEntry[];
	/** 保存中 */
	saving: boolean;
	/** 汇率是否已配置（未配置时禁用人民币） */
	rateConfigured: boolean;
	/** 关闭 */
	onCancel: () => void;
	/** 提交价目 */
	onSubmit: (price: PetModelPrice) => void;
	/** 删除（编辑态） */
	onDelete?: () => void;
};

/** 模型计价配置抽屉 */
export function ModelPricingDrawer({
	open,
	initial,
	providers,
	entries,
	saving,
	rateConfigured,
	onCancel,
	onSubmit,
	onDelete,
}: Props) {
	const { t } = useI18n();
	const [form] = Form.useForm<ModelPricingFormValues>();
	// info 目录变化不重置正在编辑的表单：打开时读取最新目录快照
	const providersRef = useRef(providers);
	providersRef.current = providers;
	const entriesRef = useRef(entries);
	entriesRef.current = entries;

	useEffect(() => {
		if (!open) {
			return;
		}
		form.setFieldsValue(buildFormValues(initial, providersRef.current, entriesRef.current));
	}, [open, initial, form]);

	const providerId = Form.useWatch('providerId', form);
	const currency = (Form.useWatch('currency', form) as PriceCurrency | undefined) ?? 'USD';
	const markupMode = Form.useWatch('markupMode', form);
	const peakMode = Form.useWatch('peakMode', form) ?? 'off';

	/** provider 选项（含历史价目回退项） */
	const providerOptions = useMemo(() => {
		const options = providers.map((provider) => ({
			value: provider.id,
			label: provider.displayName?.trim() || provider.id,
		}));
		const hasProvider =
			initial &&
			providers.some((provider) => normalizeProviderKey(provider.id) === initial.providerId);
		if (initial && !hasProvider && !options.some((option) => option.value === initial.providerId)) {
			options.unshift({
				value: initial.providerId,
				label: initial.providerLabel?.trim() || initial.providerId,
			});
		}
		return options;
	}, [providers, initial]);

	/** model 选项（含历史价目回退项） */
	const modelOptions = useMemo(() => {
		const options = modelsOfProvider(entries, providerId).map((entry) => ({
			value: entry.id,
			label: entry.displayName?.trim() || entry.requestName || entry.id,
		}));
		if (initial && normalizeProviderKey(providerId ?? '') === initial.providerId) {
			const fallback = `${CUSTOM_MODEL_VALUE_PREFIX}${initial.modelId}`;
			if (!options.some((option) => option.value === fallback)) {
				options.unshift({
					value: fallback,
					label: initial.modelLabel?.trim() || initial.modelId,
				});
			}
		}
		return options;
	}, [entries, providerId, initial]);

	/** provider 切换后默认选中该 provider 的首个模型 */
	const handleProviderChange = useCallback(
		(nextProviderId: string) => {
			const first = modelsOfProvider(entries, nextProviderId)[0];
			form.setFieldsValue({ providerId: nextProviderId, modelEntryId: first?.id ?? '' });
		},
		[entries, form]
	);

	/** 提交表单 */
	const handleFinish = useCallback(
		(values: ModelPricingFormValues) => {
			const price = buildPriceFromForm(values, initial, providers, entries);
			if (price) {
				onSubmit(price);
			}
		},
		[initial, providers, entries, onSubmit]
	);

	const markupModeValue = markupMode ?? 'none';

	return (
		<Drawer
			open={open}
			title={initial ? t('settings.models.pricing.editTitle') : t('settings.models.pricing.createTitle')}
			width={560}
			destroyOnHidden
			rootClassName="ref-builtin-drawer ref-price-drawer"
			getContainer={getYunaRootPopupContainer}
			onClose={onCancel}
			footer={
				<div className="ref-price-drawer-footer">
					{initial && onDelete ? (
						<Button danger autoInsertSpace={false} disabled={saving} onClick={onDelete}>
							{t('settings.models.pricing.delete')}
						</Button>
					) : null}
					<span className="ref-price-drawer-footer-gap" />
					<Button autoInsertSpace={false} disabled={saving} onClick={onCancel}>
						{t('common.cancel')}
					</Button>
					<Button type="primary" autoInsertSpace={false} loading={saving} onClick={() => form.submit()}>
						{t('settings.models.pricing.save')}
					</Button>
				</div>
			}
		>
			<Form form={form} layout="vertical" preserve={false} onFinish={handleFinish}>
				<Form.Item
					name="providerId"
					label={t('settings.models.pricing.provider')}
					rules={[{ required: true, message: t('settings.models.pricing.provider') }]}
				>
					<Select options={providerOptions} onChange={handleProviderChange} />
				</Form.Item>
				<Form.Item
					name="modelEntryId"
					label={t('settings.models.pricing.model')}
					rules={[{ required: true, message: t('settings.models.pricing.model') }]}
				>
					<Select options={modelOptions} showSearch optionFilterProp="label" />
				</Form.Item>
				<Form.Item
					name="currency"
					label={t('settings.models.pricing.currency')}
					extra={
						rateConfigured
							? t('settings.models.pricing.currencyHint')
							: t('settings.models.pricing.rateRequired')
					}
				>
					<Select<PriceCurrency>
						options={[
							{ value: 'USD', label: t('settings.models.pricing.currencyUsd') },
							{
								value: 'CNY',
								label: t('settings.models.pricing.currencyCny'),
								disabled: !rateConfigured,
							},
						]}
					/>
				</Form.Item>
				<Form.Item
					name="crossProvider"
					label={t('settings.models.pricing.sameModel')}
					extra={t('settings.models.pricing.sameModelDesc')}
					valuePropName="checked"
				>
					<Switch />
				</Form.Item>
				<div className="ref-price-pair-grid">
					<Form.Item name="input" label={t('settings.models.pricing.input')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
					<Form.Item name="output" label={t('settings.models.pricing.output')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
					<Form.Item name="cacheRead" label={t('settings.models.pricing.cacheRead')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
					<Form.Item name="cacheWrite" label={t('settings.models.pricing.cacheWrite')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
				</div>
				<Form.Item name="markupMode" label={t('settings.models.pricing.markupMode')}>
					<Select
						options={[
							{ value: 'none', label: t('settings.models.pricing.markupNone') },
							{ value: 'percent', label: t('settings.models.pricing.markupPercent') },
							{ value: 'multiplier', label: t('settings.models.pricing.markupMultiplier') },
							{ value: 'fixed', label: t('settings.models.pricing.markupFixed', { currency: priceCurrencySymbol(currency) }) },
						]}
					/>
				</Form.Item>
				{markupModeValue !== 'none' ? (
					<Form.Item name="markupValue" label={t('settings.models.pricing.markupValue')}>
						<InputNumber
							min={0}
							step={0.01}
							className="ref-price-number"
							addonBefore={markupModeValue === 'fixed' ? priceCurrencySymbol(currency) : undefined}
						/>
					</Form.Item>
				) : null}
				<ModelPricingPeakFields peakMode={peakMode} currency={currency} />
			</Form>
		</Drawer>
	);
}
