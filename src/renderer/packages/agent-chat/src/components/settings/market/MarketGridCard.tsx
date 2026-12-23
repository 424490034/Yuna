/**
 * MarketGridCard — 市场页通用卡片（图标徽章 + 名称 + 描述 + 来源徽标 + 操作按钮插槽）。
 * 三列响应式网格容器与筛选 chips 也在此定义，供三个 tab 复用。
 */
import { useState, type ReactNode } from 'react';
import { Skeleton } from 'antd';
import { MarketSourceBadge } from './MarketSourceBadge';
import type { MarketSourceBadgeView } from './marketSourceBadgeCore';

/** 通用卡入参 */
export interface MarketGridCardProps {
	/** 名称 */
	name: string;
	/** 描述（两行截断） */
	description?: string;
	/** 徽章图标字符（类型首字符兜底） */
	avatarText?: string;
	/** 来源图标 URL（可选；加载失败回退首字符徽章） */
	iconUrl?: string;
	/** 来源徽标文本列表 */
	badges?: string[];
	/** 解析后的来源徽标（由真实市场条目字段推导；缺省不渲染） */
	sourceBadge?: MarketSourceBadgeView | null;
	/** 是否使用警示徽标色调（冲突提示） */
	badgeWarn?: boolean;
	/** 操作按钮插槽（右侧纵向居中） */
	action?: ReactNode;
	/** 附加类名（如安装中态） */
	className?: string;
	/** 整卡点击回调（命中后卡片显示可点击态） */
	onClick?: () => void;
}

/** 卡片图标：优先渲染 URL 图片，缺失或加载失败回退首字符徽章 */
function MarketCardAvatar({ iconUrl, label }: { iconUrl?: string; label: string }) {
	const [failed, setFailed] = useState(false);
	if (iconUrl && !failed) {
		return (
			<img
				className="ref-market-card-icon"
				src={iconUrl}
				alt=""
				loading="lazy"
				onError={() => setFailed(true)}
			/>
		);
	}
	return (
		<span className="ref-market-card-avatar" aria-hidden>
			{label.charAt(0).toUpperCase()}
		</span>
	);
}

/** 市场通用卡片 */
export function MarketGridCard({
	name,
	description,
	avatarText,
	iconUrl,
	badges,
	sourceBadge,
	badgeWarn = false,
	action,
	className,
	onClick,
}: MarketGridCardProps) {
	return (
		<div
			className={`ref-market-card ${onClick ? 'ref-market-card--clickable' : ''} ${className ?? ''}`}
			onClick={onClick}
		>
			<div className="ref-market-card-head">
				<MarketCardAvatar iconUrl={iconUrl} label={avatarText || name} />
				<span className="ref-market-card-name" title={name}>
					{name}
				</span>
				{action ? <span className="ref-market-card-action">{action}</span> : null}
			</div>
			{description ? <p className="ref-market-card-desc">{description}</p> : null}
			{(badges && badges.length > 0) || sourceBadge ? (
				<div className="ref-market-card-badges">
					{sourceBadge ? <MarketSourceBadge badge={sourceBadge} /> : null}
					{badges?.map((badge) => (
						<span
							key={badge}
							className={`ref-market-badge ${badgeWarn ? 'ref-market-badge--warn' : ''}`}
						>
							{badge}
						</span>
					))}
				</div>
			) : null}
		</div>
	);
}

/** 卡片网格容器入参 */
export interface MarketGridProps {
	/** 卡片列表（已是筛选/搜索后的最终列表） */
	children: ReactNode;
}

/** 三列响应式网格容器（≥1200 三列 / 800-1200 两列 / <800 单列） */
export function MarketGrid({ children }: MarketGridProps) {
	return <div className="ref-market-grid">{children}</div>;
}

/** 三列骨架卡（加载态占位，6 张） */
export function MarketGridSkeleton() {
	return (
		<div className="ref-market-grid" role="status" aria-label="market-skeleton">
			{Array.from({ length: 6 }, (_, index) => (
				<div key={`sk-${index}`} className="ref-market-skeleton-card">
					<Skeleton active avatar paragraph={{ rows: 2 }} />
				</div>
			))}
		</div>
	);
}

/** 筛选 chip 定义 */
export interface MarketChipOption {
	/** chip 值 */
	value: string;
	/** 展示文本 */
	label: string;
}

/** chips 行入参 */
export interface MarketChipsProps {
	/** chip 选项列表 */
	options: MarketChipOption[];
	/** 当前选中值 */
	value: string;
	/** 选中变更回调 */
	onChange: (next: string) => void;
}

/** 筛选 chips 行（单选即时过滤） */
export function MarketChips({ options, value, onChange }: MarketChipsProps) {
	return (
		<div className="ref-market-chips" role="tablist">
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					role="tab"
					aria-selected={value === option.value}
					className={`ref-market-chip ${value === option.value ? 'is-active' : ''}`}
					onClick={() => onChange(option.value)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}

/** 空态文案入参 */
export interface MarketEmptyProps {
	/** 空态主文案 */
	text: string;
	/** 空态附带的恢复操作（如重试搜索） */
	action?: ReactNode;
}

/** 空态容器（主文案 + 可选恢复操作） */
export function MarketEmpty({ text, action }: MarketEmptyProps) {
	return (
		<div className="ref-market-empty">
			<span className="ref-market-empty-text">{text}</span>
			{action ? <div className="ref-market-empty-action">{action}</div> : null}
		</div>
	);
}

