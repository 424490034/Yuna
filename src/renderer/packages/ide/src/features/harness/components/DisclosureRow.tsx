/**
 * 折叠行：二级以下信息默认收起，点击展开
 */
import React, { useCallback, useState, type ReactNode } from 'react';

/** 折叠行 Props */
export interface DisclosureRowProps {
	/** 折叠标题 */
	title: string;
	/** 标题右侧计数或摘要 */
	summary?: string;
	/** 默认是否展开 */
	defaultOpen?: boolean;
	/** 折叠内容 */
	children: ReactNode;
}

/**
 * 折叠行组件。
 */
export const DisclosureRow: React.FC<DisclosureRowProps> = ({
	title,
	summary,
	defaultOpen = false,
	children,
}) => {
	/** 是否展开 */
	const [open, setOpen] = useState(defaultOpen);

	/** 切换展开 */
	const toggle = useCallback(() => {
		setOpen((prev) => !prev);
	}, []);

	return (
		<div className={open ? 'harness-disclosure is-open' : 'harness-disclosure'}>
			<button type="button" className="harness-disclosure-head" onClick={toggle} aria-expanded={open}>
				<span className="harness-disclosure-arrow" aria-hidden="true">
					{open ? '▾' : '▸'}
				</span>
				<span className="harness-disclosure-title">{title}</span>
				{summary ? <span className="harness-muted">{summary}</span> : null}
			</button>
			{open ? <div className="harness-disclosure-body">{children}</div> : null}
		</div>
	);
};

