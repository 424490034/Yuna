/** 会话总览可折叠分区壳。 */
import { useId, type ReactNode } from 'react';
import { IconChevron } from '../../common/icons';

/** 可折叠分区入参 */
export interface SessionOverviewSectionProps {
	/** 分区稳定 id（折叠状态键与测试定位用） */
	readonly id: string;
	/** 分区标题 */
	readonly title: string;
	/** 是否处于折叠态 */
	readonly collapsed: boolean;
	/** 切换折叠态回调 */
	readonly onToggle: (id: string) => void;
	/** 分区内容 */
	readonly children: ReactNode;
}

/** 可折叠分区：标题行按钮控制内容显隐，折叠时不挂载内容。 */
export function SessionOverviewSection({
	id,
	title,
	collapsed,
	onToggle,
	children,
}: SessionOverviewSectionProps) {
	/** 内容区域 id（aria-controls 关联） */
	const bodyId = useId();
	return (
		<section className="ref-session-overview-section" data-session-overview-section={id}>
			<button
				type="button"
				className="ref-session-overview-section-head"
				aria-expanded={!collapsed}
				aria-controls={bodyId}
				onClick={() => onToggle(id)}
			>
				<span>{title}</span>
				<span
					className={`ref-session-overview-chevron ${collapsed ? 'is-collapsed' : ''}`}
					aria-hidden="true"
				>
					<IconChevron />
				</span>
			</button>
			{collapsed ? null : (
				<div id={bodyId} className="ref-session-overview-section-body">
					{children}
				</div>
			)}
		</section>
	);
}
