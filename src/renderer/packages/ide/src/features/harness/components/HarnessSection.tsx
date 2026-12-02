/**
 * 页面区块容器：统一的块标题 + 说明 + 内容槽
 */
import React, { type ReactNode } from 'react';

/** 区块 Props */
export interface HarnessSectionProps {
	/** 区块标题 */
	title: string;
	/** 区块说明（一句话职责） */
	desc: string;
	/** 数据来源说明（接口或派生规则），便于对照后端契约 */
	source?: string;
	/** 区块内容（可选） */
	children?: ReactNode;
}

/** 页面区块容器 */
export const HarnessSection: React.FC<HarnessSectionProps> = ({ title, desc, source, children }) => (
	<section className="harness-card">
		<h2 className="harness-card-title">{title}</h2>
		<p className="harness-card-desc">{desc}</p>
		{source ? (
			<div className="harness-placeholder">
				<span className="tag">数据来源</span>
				<span>{source}</span>
			</div>
		) : null}
		{children}
	</section>
);

