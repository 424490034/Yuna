/**
 * SCM 分节外壳 — 标题行（折叠开关 + 右侧动作）与可折叠内容区。
 *
 * Graph 与 Repositories 分节共用同一套标题样式与折叠交互。
 */

import type { ReactNode } from 'react';

/** 分节外壳属性 */
export interface ScmSectionShellProps {
	/** 分节标题文案 */
	title: string;
	/** 是否展开 */
	expanded: boolean;
	/** 切换展开 */
	onToggle(): void;
	/** 标题行右侧动作 */
	actions?: ReactNode;
	/** 内容区附加类名 */
	bodyClassName?: string;
	/** 内容 */
	children: ReactNode;
}

/** SCM 分节外壳 */
export function ScmSectionShell({
	title,
	expanded,
	onToggle,
	actions,
	bodyClassName,
	children,
}: ScmSectionShellProps) {
	return (
		<section className="ref-scmv-section">
			<div className="ref-scmv-section-head">
				<button
					type="button"
					className="ref-scmv-section-toggle"
					aria-expanded={expanded}
					onClick={onToggle}
				>
					<span className={`ref-scmv-section-chev${expanded ? '' : ' is-collapsed'}`}>▸</span>
					<span className="ref-scmv-section-title">{title}</span>
				</button>
				{actions ? <div className="ref-scmv-section-actions">{actions}</div> : null}
			</div>
			{expanded ? (
				<div className={`ref-scmv-section-body${bodyClassName ? ` ${bodyClassName}` : ''}`}>
					{children}
				</div>
			) : null}
		</section>
	);
}
