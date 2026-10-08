/**
 * ExtensionsPane — IDE 扩展面板（Phase 5）。
 *
 * 结构对照 VS Code 扩展视图：标题栏动作（刷新 / 从 VSIX 安装）+ 工具栏（搜索 + [已安装|市场]）+
 * 列表分区 + 详情视图。本组件只做组装：数据流与写动作全部收敛在 useExtensionsPanel，
 * 行/详情/工具栏均为纯展示组件（ExtensionsPaneParts / ExtensionsPaneChrome / ExtensionsPaneSections）。
 */
import { memo, useCallback, useState } from 'react';
import { useI18n } from '../../i18n';
import { IconDownload, IconRefresh, IconSync } from '../common/icons';
import { resolveVsixDropPath } from '../../extensions/extVsixDrop';
import { useExtensionsPanel } from '../../extensions/hooks/useExtensionsPanel';
import { ExtensionsDetailSection, ExtensionsToolbar } from './ExtensionsPaneChrome';
import { ExtensionsErrorBar } from './ExtensionsPaneParts';
import { ExtensionsInstalledSection, ExtensionsMarketSection } from './ExtensionsPaneSections';

/** shell 通道类型（推送订阅用） */
type Shell = NonNullable<Window['yunaShell']>;

/** 扩展面板 */
export const ExtensionsPane = memo(function ExtensionsPane({ shell }: { shell: Shell | undefined }) {
	const { t } = useI18n();
	const panel = useExtensionsPanel(shell);
	const { installed, market } = panel;
	/** 当前详情已安装版本（详情打开时据此切换安装/卸载按钮） */
	const detailInstalledVersion = panel.detail ? installed.versionOf.get(panel.detail.id) ?? null : null;
	/** 拖放落点高亮（拖入 .vsix 时整面板作为投放区） */
	const [dropActive, setDropActive] = useState(false);

	/** 拖放进入：接管系统默认行为（否则 Electron 会直接打开文件） */
	const handleDragOver = useCallback((event: React.DragEvent) => {
		event.preventDefault();
		setDropActive(true);
	}, []);

	/** 拖放离开：仅在真正离开面板时取消高亮 */
	const handleDragLeave = useCallback((event: React.DragEvent) => {
		if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
			return;
		}
		setDropActive(false);
	}, []);

	/** 落点：解析绝对路径后按 .vsix 安装；非 .vsix 或路径不可解析时如实提示 */
	const handleDrop = useCallback(
		(event: React.DragEvent) => {
			event.preventDefault();
			setDropActive(false);
			const result = resolveVsixDropPath(Array.from(event.dataTransfer.files ?? []), shell?.getPathForFile);
			if (result.path) {
				panel.installVsixPath(result.path);
				return;
			}
			if (result.fileCount > 0) {
				panel.reportError(t('extensions.dropVsixInvalid'));
			}
		},
		[panel, shell, t]
	);

	return (
		<div
			className={`ref-extensions-pane ${dropActive ? 'is-drop-target' : ''}`}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
		>
			<div className="ref-editor-sidebar-section-bar">
				<div className="ref-editor-sidebar-section-title">
					<span className="ref-editor-sidebar-section-name">{t('extensions.title')}</span>
				</div>
				<div className="ref-editor-sidebar-section-actions">
					<button
						type="button"
						className="ref-editor-sidebar-action"
						title={t('extensions.refresh')}
						aria-label={t('extensions.refresh')}
						aria-busy={installed.loading}
						onClick={panel.refreshAll}
					>
						<IconRefresh />
					</button>
					<button
						type="button"
						className="ref-editor-sidebar-action"
						title={t('extensions.installFromVsix')}
						aria-label={t('extensions.installFromVsix')}
						aria-busy={panel.busyId === 'vsix'}
						disabled={panel.busyId === 'vsix'}
						onClick={panel.installFromVsix}
					>
						<IconDownload />
					</button>
					<button
						type="button"
						className="ref-editor-sidebar-action"
						title={t('extensions.sync.action')}
						aria-label={t('extensions.sync.action')}
						aria-busy={panel.vscodeSync.busy}
						disabled={panel.vscodeSync.busy}
						onClick={panel.syncFromVscode}
					>
						<IconSync />
					</button>
				</div>
			</div>

			{panel.detailOpen ? (
				<div className="ref-extensions-scroll" data-testid="extensions-detail-scroll">
					<ExtensionsDetailSection
						detail={panel.detail}
						loading={panel.detailLoading}
						installedVersion={detailInstalledVersion}
						busy={panel.busyId === panel.detail?.id}
						t={t}
						onBack={panel.closeDetail}
						onInstall={() => panel.detail && panel.installFromMarket(panel.detail.id, panel.detail.version)}
						onUninstall={panel.uninstallFromDetail}
					/>
					{panel.actionError ? (
						<ExtensionsErrorBar text={panel.actionError} retryLabel={t('extensions.retry')} />
					) : null}
				</div>
			) : (
				<>
					<ExtensionsToolbar
						section={panel.section}
						query={panel.query}
						installedCount={installed.count}
						marketplaceUrl={panel.marketplaceUrl}
						t={t}
						onSectionChange={panel.setSection}
						onQueryChange={panel.setQuery}
					/>

					{/* info 同步/加载进行中优先显示进度（x/y + 当前扩展），结束后回落结论摘要 */}
					{panel.vscodeSync.progress &&
					(panel.vscodeSync.busy || panel.vscodeSync.progress.done < panel.vscodeSync.progress.total) ? (
						<div className="ref-extensions-sync-note" data-testid="extensions-sync-note">
							{panel.vscodeSync.progress.phase === 'register'
								? t('extensions.sync.progressRegister', {
										done: panel.vscodeSync.progress.done,
										total: panel.vscodeSync.progress.total,
										id: panel.vscodeSync.progress.id,
									})
								: t('extensions.sync.progressImport', {
										done: panel.vscodeSync.progress.done,
										total: panel.vscodeSync.progress.total,
										id: panel.vscodeSync.progress.id,
									})}
						</div>
					) : panel.vscodeSync.result ? (
						<div className="ref-extensions-sync-note" data-testid="extensions-sync-note">
							{t('extensions.sync.result', {
								imported: panel.vscodeSync.result.imported.length,
								skipped: panel.vscodeSync.result.skipped.length,
								failed: panel.vscodeSync.result.failed.length,
							})}
						</div>
					) : null}

					<div className="ref-extensions-scroll" data-testid="extensions-scroll">
						{panel.actionError ? (
							<ExtensionsErrorBar text={panel.actionError} retryLabel={t('extensions.retry')} />
						) : null}
						{panel.section === 'installed' ? (
							<ExtensionsInstalledSection
								items={installed.items}
								loading={installed.loading}
								error={installed.error}
								keyword={panel.query.trim()}
								busyId={panel.busyId}
								pendingRemove={panel.pendingRemove}
								t={t}
								onRetry={() => void installed.refresh()}
								onToggle={panel.toggleEnabled}
								onRequestRemove={panel.requestRemove}
								onCancelRemove={panel.cancelRemove}
								onConfirmRemove={panel.confirmRemove}
							/>
						) : (
							<ExtensionsMarketSection
								items={market.items}
								loading={market.loading}
								error={market.error}
								hasQuery={panel.query.trim().length > 0}
								busyId={panel.busyId}
								progress={installed.progress}
								installedVersionOf={installed.versionOf}
								t={t}
								onRetry={market.retry}
								onOpen={panel.openDetail}
								onInstall={panel.installFromMarket}
							/>
						)}
					</div>
				</>
			)}
			{dropActive ? <div className="ref-extensions-drop-hint">{t('extensions.dropVsixHint')}</div> : null}
		</div>
	);
});
