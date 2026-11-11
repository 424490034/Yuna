/** 模型计价全局币种与汇率设置栏 */
import { useCallback, useEffect, useState } from 'react';
import { Button, InputNumber, Select } from 'antd';
import {
	PRICE_RATE_FRACTION_DIGITS,
	cnyToUsdRate,
	normalizePriceCurrency,
	type PriceCurrency,
} from '../../../../../../../../../shared/ide/petPricing';
import { useI18n } from '../../../i18n';

type Props = {
	/** 当前全局统计币种 */
	currency: PriceCurrency;
	/** 当前汇率：1 USD = ? CNY（<=0 表示未配置） */
	usdToCny: number;
	/** 保存中 */
	saving: boolean;
	/** 保存全局币种与汇率 */
	onSave: (patch: { pricingCurrency: PriceCurrency; usdToCny: number }) => void;
};

/** 保留 4 位小数（仅用于展示） */
function roundRate(value: number): number {
	return Number(value.toFixed(PRICE_RATE_FRACTION_DIGITS));
}

/** 全局币种与汇率设置栏 */
export function ModelPricingCurrencyBar({ currency, usdToCny, saving, onSave }: Props) {
	const { t } = useI18n();
	/** 草稿币种 */
	const [draftCurrency, setDraftCurrency] = useState<PriceCurrency>(currency);
	/** 草稿美元兑人民币（保存精度） */
	const [usdRate, setUsdRate] = useState(usdToCny);
	/** 草稿人民币兑美元（展示精度） */
	const [cnyRate, setCnyRate] = useState(cnyToUsdRate(usdToCny));

	// info 外部设置变化时回填草稿
	useEffect(() => {
		setDraftCurrency(normalizePriceCurrency(currency));
		setUsdRate(usdToCny);
		setCnyRate(cnyToUsdRate(usdToCny));
	}, [currency, usdToCny]);

	/** 汇率是否可用 */
	const rateConfigured = usdRate > 0;

	/** 修改美元兑人民币：反向按倒数联动 */
	const handleUsdRate = useCallback((value: number | null) => {
		const next = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
		setUsdRate(next);
		setCnyRate(cnyToUsdRate(next));
	}, []);

	/** 修改人民币兑美元：正向按倒数联动 */
	const handleCnyRate = useCallback((value: number | null) => {
		const next = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
		setCnyRate(next);
		setUsdRate(next > 0 ? 1 / next : 0);
	}, []);

	/** 保存全局币种与汇率 */
	const handleSave = useCallback(() => {
		if (draftCurrency === 'CNY' && !rateConfigured) {
			return;
		}
		onSave({ pricingCurrency: draftCurrency, usdToCny: usdRate });
	}, [draftCurrency, rateConfigured, onSave, usdRate]);

	return (
		<div className="ref-price-currency-bar">
			<div className="ref-price-currency-head">
				<span className="ref-price-currency-title">{t('settings.models.pricing.globalCurrency')}</span>
				<span className="ref-price-currency-desc">{t('settings.models.pricing.globalCurrencyDesc')}</span>
			</div>
			<div className="ref-price-currency-row">
				<Select<PriceCurrency>
					className="ref-price-currency-select"
					value={draftCurrency}
					options={[
						{ value: 'USD', label: t('settings.models.pricing.currencyUsd') },
						{
							value: 'CNY',
							label: t('settings.models.pricing.currencyCny'),
							disabled: !rateConfigured,
						},
					]}
					onChange={(value) => setDraftCurrency(normalizePriceCurrency(value))}
				/>
				<span className="ref-price-currency-rate-label">{t('settings.models.pricing.rateUsdToCny')}</span>
				<InputNumber
					className="ref-price-currency-rate"
					min={0}
					step={0.0001}
					precision={PRICE_RATE_FRACTION_DIGITS}
					value={roundRate(usdRate)}
					onChange={handleUsdRate}
				/>
				<span className="ref-price-currency-rate-label">{t('settings.models.pricing.rateCnyToUsd')}</span>
				<InputNumber
					className="ref-price-currency-rate"
					min={0}
					step={0.0001}
					precision={PRICE_RATE_FRACTION_DIGITS}
					value={roundRate(cnyRate)}
					onChange={handleCnyRate}
				/>
				<Button
					type="primary"
					autoInsertSpace={false}
					loading={saving}
					disabled={draftCurrency === 'CNY' && !rateConfigured}
					onClick={handleSave}
				>
					{t('settings.models.pricing.rateSave')}
				</Button>
			</div>
			{draftCurrency === 'CNY' && !rateConfigured ? (
				<span className="ref-price-currency-warn">{t('settings.models.pricing.rateRequired')}</span>
			) : null}
		</div>
	);
}
