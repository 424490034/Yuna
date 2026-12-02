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
	/** 区块内容（可选） */
	children?: ReactNode;
}

/** 页面区块容器 */
export const HarnessSection: React.FC<HarnessSectionProps> = ({ title, desc, children }) => (
	<section className="harness-card">
		<h2 className="harness-card-title">{title}</h2>
		<p className="harness-card-desc">{desc}</p>
		{children}
	</section>
);

