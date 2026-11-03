/**
 * 设置面板加载骨架屏（Suspense fallback 共用）。
 */
import { Skeleton } from 'antd';

/** 设置面板骨架屏 */
export function SettingsPanelSkeleton() {
	return (
		<div className="ref-settings-skeleton" aria-hidden>
			{/* info 标题骨架 */}
			<Skeleton active title={{ width: 180 }} paragraph={false} />
			{/* info 两张卡片骨架 */}
			{Array.from({ length: 2 }, (_, index) => (
				<div key={`settings-skeleton-card-${index}`} className="ref-settings-skeleton-card">
					<Skeleton active title paragraph={{ rows: 2 }} />
				</div>
			))}
		</div>
	);
}
