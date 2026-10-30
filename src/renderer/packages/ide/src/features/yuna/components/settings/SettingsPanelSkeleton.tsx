/**
 * 设置面板加载骨架屏（Suspense fallback 共用）。
 */

/** 设置面板骨架屏 */
export function SettingsPanelSkeleton() {
	return (
		<div className="ref-settings-skeleton" aria-hidden>
			<div className="ref-settings-skeleton-line ref-settings-skeleton-line--title" />
			<div className="ref-settings-skeleton-card">
				<div className="ref-settings-skeleton-line ref-settings-skeleton-line--short" />
				<div className="ref-settings-skeleton-line" />
				<div className="ref-settings-skeleton-line" />
				<div className="ref-settings-skeleton-line ref-settings-skeleton-line--short" />
			</div>
			<div className="ref-settings-skeleton-card">
				<div className="ref-settings-skeleton-line ref-settings-skeleton-line--medium" />
				<div className="ref-settings-skeleton-line" />
				<div className="ref-settings-skeleton-line ref-settings-skeleton-line--short" />
			</div>
		</div>
	);
}
