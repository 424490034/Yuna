import React, { useCallback, useMemo, useState } from 'react';
import { priceCurrencySymbol, type PriceCurrency } from '../../../../../../../../shared/ide/petPricing';

/** 会话费用 pill 属性 */
export type ComposerCostPillProps = {
	/** 当前会话累计费用（全局币种；null=无数据隐藏） */
	sessionCost: number | null;
	/** 费用币种 */
	currency: PriceCurrency;
	/** 本轮（最近一次收工）费用（全局币种；null=无数据） */
	turnCost: number | null;
	/** 三桶明细（缓存命中/未命中/输出，全局币种；null=无数据） */
	buckets: { cacheRead: number; input: number; output: number } | null;
	/** 翻译函数 */
	t: (key: string) => string;
};

/** 简易金额格式化（<0.01 显示占位） */
const fmt = (amount: number, currency: PriceCurrency): string => {
	const symbol = priceCurrencySymbol(currency);
	return amount > 0 && amount < 0.01 ? '<0.01' : `${symbol}${amount.toFixed(2)}`;
};

/** 会话费用 pill（输入框下方统计行内；点击展开三桶明细弹层） */
export const ComposerCostPill = ({
	sessionCost,
	currency,
	turnCost,
	buckets,
	t,
}: ComposerCostPillProps) => {
	/** 明细弹层开关 */
	const [open, setOpen] = useState(false);

	/** 开关切换 */
	const toggle = useCallback(() => {
		setOpen((prev) => !prev);
	}, []);

	/** 明细行（三桶；无数据时整体隐藏） */
	const detail = useMemo(() => {
		if (!buckets) {
			return [];
		}
		return [
			{ key: 'turn', label: t('cost.turn.label'), value: turnCost },
			{ key: 'cacheRead', label: t('cost.bucket.cacheRead'), value: buckets.cacheRead },
			{ key: 'input', label: t('cost.bucket.input'), value: buckets.input },
			{ key: 'output', label: t('cost.bucket.output'), value: buckets.output },
		];
	}, [buckets, turnCost, t]);

	/** 无费用数据不渲染（保持统计行整洁） */
	if (sessionCost === null) {
		return null;
	}

	return (
		<div className="ref-cost-pill-wrap">
			<button type="button" className="ref-cost-pill" title={t('cost.sessionPill.title')} onClick={toggle}>
				{`${t('cost.pill.prefix')} ${fmt(sessionCost, currency)}`}
			</button>
			{open && detail.length > 0 ? (
				<div className="ref-cost-pill-detail" role="dialog">
					{detail.map((item) => (
						<div key={item.key} className="ref-cost-pill-detail-row">
							<span>{item.label}</span>
							<span>{item.value === null ? '—' : fmt(item.value, currency)}</span>
						</div>
					))}
				</div>
			) : null}
		</div>
	);
};
