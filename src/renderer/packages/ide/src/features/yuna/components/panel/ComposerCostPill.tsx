import React, { useCallback, useMemo, useState } from 'react';
import type { PriceCurrency } from '../../../../../../../../shared/ide/petPricing';
import { formatSessionCost, sumForkBaselineCost } from '../../utils/sessionInfoFormat';
import { formatTokenCount } from '../../utils/tokenFormat';
import type {
	ThreadCostBuckets,
	ThreadCostForkBaseline,
	ThreadCostTokens,
} from '../../hooks/useThreadCost';

/** 会话费用展示数据（输入框下方 pill 与浮框共用） */
export type ComposerCostData = {
	/** 当前会话累计费用（全局币种；null=无数据隐藏） */
	sessionCost: number | null;
	/** 本轮（最近一次收工）费用（全局币种；null=无数据） */
	turnCost: number | null;
	/** 费用币种 */
	currency: PriceCurrency;
	/** 四桶明细（缓存命中/未命中/写入/输出，全局币种；null=无数据） */
	buckets: ThreadCostBuckets | null;
	/** 四桶 token（与费用桶同口径） */
	tokens: ThreadCostTokens | null;
	/** 缓存节省金额（全局币种；null=无数据） */
	saved: number | null;
	/** fork 花费基线（分叉前旧花费；null/缺省=非 fork 或无基线） */
	forkBaseline?: ThreadCostForkBaseline | null;
};

/** 会话费用 pill 属性 */
export type ComposerCostPillProps = ComposerCostData & {
	/** 翻译函数 */
	t: (key: string) => string;
};

/** 会话费用 pill（输入框下方统计行内；点击展开本轮 + 四桶明细弹层） */
export const ComposerCostPill = ({
	sessionCost,
	currency,
	turnCost,
	buckets,
	tokens,
	saved,
	forkBaseline,
	t,
}: ComposerCostPillProps) => {
	/** 明细弹层开关 */
	const [open, setOpen] = useState(false);

	/** 开关切换 */
	const toggle = useCallback(() => {
		setOpen((prev) => !prev);
	}, []);

	/** 本次费用（负值/非有限钳制为 0；分叉后本次从 0 起算） */
	const currentCost = useMemo(
		() =>
			typeof sessionCost === 'number' && Number.isFinite(sessionCost)
				? Math.max(0, sessionCost)
				: 0,
		[sessionCost],
	);

	/** fork 前旧花费合计（无基线/非正合计为 null，不展示假旧花费） */
	const forkSpend = useMemo(() => sumForkBaselineCost(forkBaseline), [forkBaseline]);

	/** 悬浮提示：有 fork 基线时附完整本次与旧花费金额 */
	const pillTitle = useMemo(() => {
		const base = t('cost.sessionPill.title');
		if (forkSpend === null) {
			return base;
		}
		const current = `${t('cost.pill.currentLabel')}: ${formatSessionCost(currentCost, currency, 4)}`;
		const fork = `${t('cost.pill.forkBaselineLabel')}: ${formatSessionCost(forkSpend, currency, 4)}`;
		return `${base}\n${current}\n${fork}`;
	}, [currency, currentCost, forkSpend, t]);

	/** 明细行（本轮 + 四桶 + 缓存节省 + fork 旧花费；无数据时整体隐藏） */
	const detail = useMemo(() => {
		if (!buckets) {
			return [];
		}
		const rows: Array<{
			key: string;
			label: string;
			value: number | null;
			tokens?: number;
		}> = [
			{ key: 'turn', label: t('cost.turn.label'), value: turnCost },
			{ key: 'cacheRead', label: t('cost.bucket.cacheRead'), value: buckets.cacheRead, tokens: tokens?.cacheRead },
			{ key: 'input', label: t('cost.bucket.input'), value: buckets.input, tokens: tokens?.input },
			{ key: 'cacheWrite', label: t('cost.bucket.cacheWrite'), value: buckets.cacheWrite, tokens: tokens?.cacheWrite },
			{ key: 'output', label: t('cost.bucket.output'), value: buckets.output, tokens: tokens?.output },
		];
		// info 缓存节省仅在有正向节省时展示（避免 0 行噪音）
		if (saved !== null && saved > 0) {
			rows.push({ key: 'saved', label: t('cost.saved.label'), value: saved });
		}
		// info 分叉前旧花费单列（与本次累计同币种）
		if (forkSpend !== null) {
			rows.push({ key: 'forkBaseline', label: t('cost.pill.forkBaselineLabel'), value: forkSpend });
		}
		return rows;
	}, [buckets, forkSpend, saved, t, tokens, turnCost]);

	/** 无费用数据不渲染（保持统计行整洁） */
	if (sessionCost === null) {
		return null;
	}

	return (
		<div className="ref-cost-pill-wrap">
			<button type="button" className="ref-cost-pill" title={pillTitle} onClick={toggle}>
				<span className="ref-cost-pill-current">
					{`${t('cost.pill.prefix')} ${formatSessionCost(currentCost, currency)}`}
				</span>
				{forkSpend !== null ? (
					<span className="ref-cost-pill-fork">{` [${formatSessionCost(forkSpend, currency)}]`}</span>
				) : null}
			</button>
			{open && detail.length > 0 ? (
				<div className="ref-cost-pill-detail" role="dialog">
					{detail.map((item) => (
						<div key={item.key} className="ref-cost-pill-detail-row">
							<span>{item.label}</span>
							<span>
								{item.tokens !== undefined ? (
									<span className="ref-cost-pill-detail-tokens">
										{formatTokenCount(item.tokens, { hideZeroDecimals: true })}
									</span>
								) : null}
								{item.value === null ? '—' : formatSessionCost(item.value, currency)}
							</span>
						</div>
					))}
				</div>
			) : null}
		</div>
	);
};
