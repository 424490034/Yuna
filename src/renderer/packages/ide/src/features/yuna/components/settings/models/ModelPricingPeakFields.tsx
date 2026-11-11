/** 模型计价抽屉：单模型峰谷字段（模式 / 倍数 / 双套价 / 时段） */
import { Button, Form, InputNumber, Select } from 'antd';
import type { PeakMode } from '../../../../../../../../../main/utils/petDesktop/petSettings';
import { priceCurrencySymbol, type PriceCurrency } from '../../../../../../../../../shared/ide/petPricing';
import { useI18n } from '../../../i18n';

type Props = {
	/** 当前峰谷模式（Form.useWatch） */
	peakMode: PeakMode;
	/** 价目录入币种（双套价金额展示符号） */
	currency: PriceCurrency;
};

/** 小时下拉选项（0-24） */
const HOUR_OPTIONS = Array.from({ length: 25 }, (_, hour) => ({ value: hour, label: String(hour) }));

/** 单模型峰谷字段 */
export function ModelPricingPeakFields({ peakMode, currency }: Props) {
	const { t } = useI18n();
	return (
		<>
			<Form.Item name="peakMode" label={t('settings.models.pricing.peakMode')}>
				<Select
					options={[
						{ value: 'off', label: t('settings.models.pricing.peakModeOff') },
						{ value: 'multiplier', label: t('settings.models.pricing.peakModeMultiplier') },
						{ value: 'explicit', label: t('settings.models.pricing.peakModeExplicit') },
					]}
				/>
			</Form.Item>
			{peakMode === 'multiplier' ? (
				<Form.Item name="peakMultiplier" label={t('settings.models.pricing.peakMultiplier')}>
					<InputNumber min={1} step={0.1} className="ref-price-number" />
				</Form.Item>
			) : null}
			{peakMode === 'explicit' ? (
				<div className="ref-price-pair-grid">
					<Form.Item name="peakInput" label={t('settings.models.pricing.peakInput')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
					<Form.Item name="peakOutput" label={t('settings.models.pricing.peakOutput')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
					<Form.Item name="peakCacheRead" label={t('settings.models.pricing.peakCacheRead')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
					<Form.Item name="peakCacheWrite" label={t('settings.models.pricing.peakCacheWrite')}>
						<InputNumber min={0} step={0.01} className="ref-price-number" addonBefore={priceCurrencySymbol(currency)} />
					</Form.Item>
				</div>
			) : null}
			{peakMode !== 'off' ? (
				<Form.List name="peakHours">
					{(fields, { add, remove }) => (
						<Form.Item label={t('settings.models.pricing.peakHours')}>
							<div className="ref-price-hours">
								{fields.map((field) => (
									<div className="ref-price-hour-row" key={field.key}>
										<Form.Item name={[field.name, 'start']} noStyle>
											<Select options={HOUR_OPTIONS} className="ref-price-hour-select" />
										</Form.Item>
										<span className="ref-price-hour-sep">-</span>
										<Form.Item name={[field.name, 'end']} noStyle>
											<Select options={HOUR_OPTIONS} className="ref-price-hour-select" />
										</Form.Item>
										<Button type="text" danger autoInsertSpace={false} onClick={() => remove(field.name)}>
											{t('settings.models.pricing.removePeakHour')}
										</Button>
									</div>
								))}
								<Button type="dashed" autoInsertSpace={false} onClick={() => add({ start: 9, end: 12 })}>
									{t('settings.models.pricing.addPeakHour')}
								</Button>
							</div>
						</Form.Item>
					)}
				</Form.List>
			) : null}
		</>
	);
}
