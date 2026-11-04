/** 模型计价列表：空状态占位卡 / 一行两列的价目卡片 */
import type { PetModelPrice } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { useI18n } from '../../../i18n';
import { ModelPricingCard } from './ModelPricingCard';

type Props = {
	/** 已配置价目 */
	pricing: PetModelPrice[];
	/** 打开新建抽屉 */
	onAdd: () => void;
	/** 打开编辑抽屉 */
	onEdit: (index: number) => void;
};

/** 模型计价列表 */
export function ModelPricingGrid({ pricing, onAdd, onEdit }: Props) {
	const { t } = useI18n();

	if (pricing.length === 0) {
		return (
			<div className="ref-price-empty">
				<div className="ref-price-empty-title">{t('settings.models.pricing.emptyTitle')}</div>
				<p className="ref-price-empty-desc">{t('settings.models.pricing.emptyDesc')}</p>
				<button
					type="button"
					className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
					onClick={onAdd}
				>
					{t('settings.models.pricing.add')}
				</button>
			</div>
		);
	}

	return (
		<>
			<div className="ref-price-grid">
				{pricing.map((price, index) => (
					<ModelPricingCard
						key={`${price.providerId}:${price.modelId}:${index}`}
						price={price}
						onEdit={() => onEdit(index)}
					/>
				))}
			</div>
			<div className="ref-price-actions">
				<button
					type="button"
					className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
					onClick={onAdd}
				>
					{t('settings.models.pricing.add')}
				</button>
			</div>
		</>
	);
}
