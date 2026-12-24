import { memo } from 'react';
import '../../styles/editor-layout.css';
import { BrandLogo } from '../common/BrandLogo';
import { IconExplorer, IconCloudOutline, IconServerOutline } from '../../../../../../agent-chat/src/components/common/icons';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import { collectExternalDropEntries, splitExternalDropEntries } from '../../utils/editorExternalDrop';
import { isExternalFilesDrag } from '../../../../../../agent-chat/src/utils/explorerDropImport';

function workspacePathDisplayName(full: string): string {
	const norm = full.replace(/\\/g, '/');
	const parts = norm.split('/').filter(Boolean);
	return parts[parts.length - 1] ?? full;
}

function workspacePathParent(full: string): string {
	const norm = full.replace(/\\/g, '/');
	const i = norm.lastIndexOf('/');
	if (i <= 0) {
		return '';
	}
	return norm.slice(0, i);
}

export type AppWorkspaceWelcomeProps = {
	t: TFunction;
	homeRecents: string[];
	/** 最近列表中的 .yuna-workspace 文件条目（组合工作区身份） */
	workspaceFileRecents: string[];
	onOpenWorkspacePicker: () => void;
	onOpenWorkspacePath: (path: string) => void;
	/** 操作系统文件/文件夹拖入（空窗口拖入即用：文件进编辑器，文件夹打开为工作区） */
	onExternalFilesDrop: (dropped: { files: File[]; directories: File[] }) => void;
};

/** 工作区文件展示名：去 .yuna-workspace 后缀 */
function workspaceFileDisplayName(full: string): string {
	const norm = full.replace(/\\/g, '/');
	const base = norm.split('/').filter(Boolean).pop() ?? full;
	return base.replace(/\.yuna-workspace$/i, '');
}

/** 未打开工作区时的欢迎页（Agent / Editor 共用），独立 memo 避免主壳其它状态更新时整页 reconcile */
export const AppWorkspaceWelcome = memo(function AppWorkspaceWelcome({
	t,
	homeRecents,
	workspaceFileRecents,
	onOpenWorkspacePicker,
	onOpenWorkspacePath,
	onExternalFilesDrop,
}: AppWorkspaceWelcomeProps) {
	return (
		<div
			className="ref-body ref-body--editor-home"
			style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}
			// info 空窗口拖入：与编辑器区同语义，且必须 preventDefault，
			// info 否则 Electron 会按浏览器默认行为导航到 file://
			onDragOver={(e) => {
				if (!Array.from(e.dataTransfer.types).includes('Files')) return;
				e.preventDefault();
				e.dataTransfer.dropEffect = 'copy';
			}}
			onDrop={(e) => {
				if (!isExternalFilesDrag(Array.from(e.dataTransfer.types))) return;
				// info 条目必须在 drop 事件内物化：dataTransfer 只在事件期间有效
				const dropped = splitExternalDropEntries(collectExternalDropEntries(e.dataTransfer));
				if (dropped.files.length === 0 && dropped.directories.length === 0) return;
				e.preventDefault();
				onExternalFilesDrop(dropped);
			}}
		>
			<main className="ref-editor-welcome" aria-label={t('app.editorWelcomeAria')}>
				<div className="ref-editor-welcome-inner">
					<section className="ref-editor-launchpad">
						<div className="ref-editor-welcome-brand">
							<BrandLogo className="ref-editor-welcome-logo" size={44} />
							<div className="ref-editor-welcome-brand-text">
								<span className="ref-editor-welcome-wordmark">Yuna</span>
								<span className="ref-editor-welcome-tagline">{t('app.editorWelcomeTagline')}</span>
							</div>
						</div>
						<div
							className="ref-editor-welcome-actions"
							role="group"
							aria-label={t('app.editorWelcomeActionsAria')}
						>
							<button type="button" className="ref-welcome-action-card ref-welcome-action-card--primary" onClick={onOpenWorkspacePicker}>
								<span className="ref-welcome-action-icon" aria-hidden>
									<IconExplorer />
								</span>
								<span className="ref-welcome-action-copy">
									<span className="ref-welcome-action-label">{t('app.welcomeOpenProject')}</span>
									<span className="ref-welcome-action-subtitle">{t('app.welcomeOpenProjectHint')}</span>
								</span>
							</button>
							<button type="button" className="ref-welcome-action-card ref-welcome-action-card--soon" disabled title={t('app.comingSoon')}>
								<span className="ref-welcome-action-icon" aria-hidden>
									<IconCloudOutline />
								</span>
								<span className="ref-welcome-action-copy">
									<span className="ref-welcome-action-label">{t('app.welcomeCloneRepo')}</span>
									<span className="ref-welcome-action-subtitle">{t('app.welcomeCloneRepoHint')}</span>
								</span>
							</button>
							<button type="button" className="ref-welcome-action-card ref-welcome-action-card--soon" disabled title={t('app.comingSoon')}>
								<span className="ref-welcome-action-icon" aria-hidden>
									<IconServerOutline />
								</span>
								<span className="ref-welcome-action-copy">
									<span className="ref-welcome-action-label">{t('app.welcomeConnectSsh')}</span>
									<span className="ref-welcome-action-subtitle">{t('app.welcomeConnectSshHint')}</span>
								</span>
							</button>
						</div>
					</section>
					<section
						className="ref-editor-welcome-recents ref-editor-welcome-panel"
						aria-labelledby="ref-welcome-recents-title"
					>
						<div className="ref-editor-welcome-recents-head">
							<h2 id="ref-welcome-recents-title" className="ref-editor-welcome-recents-title">
								{t('app.recentProjects')}
							</h2>
							<button type="button" className="ref-welcome-view-all" onClick={onOpenWorkspacePicker}>
								{t('app.viewAllRecents', { count: String(homeRecents.length) })}
							</button>
						</div>
						{homeRecents.length === 0 && workspaceFileRecents.length === 0 ? (
						<p className="ref-editor-welcome-recents-empty muted">{t('app.noRecentsYet')}</p>
					) : (
						<div className="ref-editor-welcome-recents-list" role="list">
							{homeRecents.slice(0, 6).map((p) => (
								<button
									key={p}
									type="button"
									className="ref-welcome-recent-card"
									role="listitem"
									title={p}
									onClick={() => void onOpenWorkspacePath(p)}
								>
									<span className="ref-welcome-recent-card-icon" aria-hidden>
										<IconExplorer />
									</span>
									<span className="ref-welcome-recent-card-copy">
										<span className="ref-welcome-recent-card-name">{workspacePathDisplayName(p)}</span>
										<span className="ref-welcome-recent-card-path muted">{workspacePathParent(p) || '—'}</span>
									</span>
								</button>
							))}
							{workspaceFileRecents.slice(0, 6).map((p) => (
								<button
									key={p}
									type="button"
									className="ref-welcome-recent-card"
									role="listitem"
									title={p}
									onClick={() => void onOpenWorkspacePath(p)}
								>
									<span className="ref-welcome-recent-card-icon" aria-hidden>
										<IconExplorer />
									</span>
									<span className="ref-welcome-recent-card-copy">
										<span className="ref-welcome-recent-card-name">
											{workspaceFileDisplayName(p)}
											<span className="ref-welcome-recent-card-wsbadge">{t('app.workspaceBadge')}</span>
										</span>
										<span className="ref-welcome-recent-card-path muted">{workspacePathParent(p) || '—'}</span>
									</span>
								</button>
							))}
						</div>
					)}
					</section>
				</div>
			</main>
		</div>
	);
});
