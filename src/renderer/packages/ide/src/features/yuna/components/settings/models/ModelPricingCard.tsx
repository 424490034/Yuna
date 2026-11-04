/** 模型计价卡片：一行两列的单项价目摘要，点击进入配置抽屉 */
import type { PetModelPrice } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import type { PriceMarkupMode } from '../../../../../../../../../shared/ide/petPricing';
import { useI18n } from '../../../i18n';

type Props = {
	/** 价目配置 */
	price: PetModelPrice;
	/** 打开配置抽屉 */
	onEdit: () => void;
};

/** 加价模式展示 */
function markupText(mode: PriceMarkupMode, value: number): string {
	if (mode === 'percent') {
		return `+${value}%`;
	}
	if (mode === 'multiplier') {
		return `×${value}`;
	}
	if (mode === 'fixed') {
		return `+${value}`;
	}
	return '';
}

/** 单条模型计价卡片 */
export function ModelPricingCard({ price, onEdit }: Props) {
	const { t } = useI18n();
	const providerLabel = price.providerLabel?.trim() || price.providerId;
	const modelLabel = price.modelLabel?.trim() || price.modelId;
	const markup = markupText(price.markupMode, price.markupValue);

	return (
		<button type="button" className="ref-price-card" onClick={onEdit}>
			<span className="ref-price-card-head">
				<span className="ref-price-card-title">{modelLabel}</span>
				<span className="ref-price-card-provider">{providerLabel}</span>
			</span>
			<span className="ref-price-card-model">{price.modelId}</span>
			<span className="ref-price-card-prices">
				<span>{t('settings.models.pricing.input')} <b>{price.input}</b></span>
				<span>{t('settings.models.pricing.output')} <b>{price.output}</b></span>
				<span>{t('settings.models.pricing.cacheRead')} <b>{price.cacheRead}</b></span>
				<span>{t('settings.models.pricing.cacheWrite')} <b>{price.cacheWrite}</b></span>
			</span>
			<span className="ref-price-card-tags">
				{price.crossProvider ? (
					<span className="ref-price-tag">{t('settings.models.pricing.sameModel')}</span>
				) : null}
				{markup ? <span className="ref-price-tag">{t('settings.models.pricing.markup')} {markup}</span> : null}
				{price.peakMode && price.peakMode !== 'off' ? (
					<span className="ref-price-tag">{t('settings.models.pricing.peak')}</span>
				) : null}
			</span>
		</button>
	);
}
