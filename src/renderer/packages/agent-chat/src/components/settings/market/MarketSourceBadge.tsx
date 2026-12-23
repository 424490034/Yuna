/**
 * MarketSourceBadge — 市场卡片来源徽标（图标 + 文本 + 原生 title/aria）。
 * 样式复用 .ref-market-badge 共享类，仅按来源类别附加图标。
 */
import { BranchesOutlined, CodeOutlined, FolderOutlined, LinkOutlined } from '@ant-design/icons';
import type { MarketSourceBadgeView, MarketSourceKind } from './marketSourceBadgeCore';

/** 组件入参 */
export interface MarketSourceBadgeProps {
	/** 来源徽标展示数据 */
	badge: MarketSourceBadgeView;
}

/** 按来源类别渲染图标（图标仅装饰，语义由外层 aria-label 提供） */
function MarketSourceIcon({ kind }: { kind: MarketSourceKind }) {
	if (kind === 'npm') {
		return <CodeOutlined aria-hidden />;
	}
	if (kind === 'git') {
		return <BranchesOutlined aria-hidden />;
	}
	if (kind === 'local') {
		return <FolderOutlined aria-hidden />;
	}
	return <LinkOutlined aria-hidden />;
}

/** 来源徽标 */
export function MarketSourceBadge({ badge }: MarketSourceBadgeProps) {
	return (
		<span
			className="ref-market-badge ref-market-badge--source"
			title={badge.title}
			aria-label={badge.ariaLabel}
			data-source-kind={badge.kind}
		>
			<span className="ref-market-badge-source-icon" aria-hidden>
				<MarketSourceIcon kind={badge.kind} />
			</span>
			{badge.label}
		</span>
	);
}

