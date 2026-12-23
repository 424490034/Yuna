/**
 * ExtensionsPane — IDE 扩展面板。
 *
 * 结构对照官方扩展视图：标题栏动作（刷新 / 从 VSIX 安装）+ 工具栏（搜索 + [已安装|市场]）+
 * 列表分区（排序过滤菜单 + 72px 列表项）+ 详情视图 + 齿轮 Manage 菜单。
 * 本组件只做组装：数据流与写动作全部收敛在 useExtensionsPanel，
 * 行/详情/工具栏均为纯展示组件（ExtensionsPaneParts / ExtensionsPaneChrome / ExtensionsPaneSections）。
 */
import { memo, useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { IconDownload, IconRefresh } from '../common/icons';
import { resolveVsixDropPath } from '../../extensions/extVsixDrop';
import { useExtensionsPanel } from '../../extensions/hooks/useExtensionsPanel';
import { parseExtensionsQuery, sortExtensionItems } from './extensionsListCore';
import type { ExtensionsSortBy } from './extensionsListCore';
import { ExtensionsDetailSection, ExtensionsToolbar } from './ExtensionsPaneChrome';
import { ExtensionsErrorBar } from './ExtensionsPaneParts';
import { ExtensionsInstalledSection, ExtensionsMarketSection } from './ExtensionsPaneSections';
import { ExtensionsManageMenu } from './ExtensionsManageMenu';
import { ScmContextMenu } from '../sidebar/ScmContextMenu';
import type { ScmMenuItem } from '../sidebar/ScmContextMenu';
import type { ExtRegistryItem } from '../../extensions/extensionsClient';
import type { TFunction } from '../../i18n';

/** shell 通道类型（推送订阅用） */
type Shell = NonNullable<Window['yunaShell']>;

/** 排序键 → 文案键映射 */
const SORT_LABEL_KEY: Record<ExtensionsSortBy, string> = {
	installs: 'extensions.sortByInstalls',
	rating: 'extensions.sortByRating',
	name: 'extensions.sortByName',
	publishedDate: 'extensions.sortByPublishedDate',
};

/** 排序菜单（官方 Sort By 四项；勾选态回显当前排序） */
function ExtensionsSortMenu({
	x,
	y,
	sortBy,
	t,
	onPick,
	onClear,
	onClose,
}: {
	x: number;
	y: number;
	sortBy: ExtensionsSortBy | null;
	t: TFunction;
	onPick: (key: ExtensionsSortBy) => void;
	onClear: () => void;
	onClose: () => void;
}) {
	// 官方排序菜单四项（勾选态 = 当前生效排序）
	const items: ScmMenuItem[] = [
		...(Object.keys(SORT_LABEL_KEY) as ExtensionsSortBy[]).map((key) => ({
			key,
			label: t(SORT_LABEL_KEY[key]),
			checked: sortBy === key,
			onClick: () => onPick(key),
			separatorBefore: key === 'installs',
		})),
		{
			key: 'clear',
			label: t('extensions.filterAll'),
			checked: sortBy === null,
			onClick: onClear,
			separatorBefore: true,
		},
	];
	return <ScmContextMenu x={x} y={y} items={items} onClose={onClose} />;
}

/** 扩展面板 */
export const ExtensionsPane = memo(function ExtensionsPane({ shell }: { shell: Shell | undefined }) {
	const { t } = useI18n();
	const panel = useExtensionsPanel(shell);
	const { installed, market } = panel;
	/** 当前详情已安装版本（详情打开时据此切换安装/卸载按钮） */
	const detailInstalledVersion = panel.detail ? installed.versionOf.get(panel.detail.id) ?? null : null;
	/** 拖放落点高亮（拖入 .vsix 时整面板作为投放区） */
	const [dropActive, setDropActive] = useState(false);
	/** 当前排序键（官方 Sort By；@sort: 语法解析结果） */
	const [sortBy, setSortBy] = useState<ExtensionsSortBy | null>(null);
	/** 齿轮 Manage 菜单（扩展 id + 视口坐标） */
	const [manageMenu, setManageMenu] = useState<{ id: string; x: number; y: number; item: ExtRegistryItem | null } | null>(null);
	/** 排序菜单坐标 */
	const [sortMenu, setSortMenu] = useState<{ x: number; y: number } | null>(null);

	// 拖放进入：接管系统默认行为（否则 Electron 会直接打开文件）
	const handleDragOver = useCallback((event: React.DragEvent) => {
		event.preventDefault();
		setDropActive(true);
	}, []);

	// 拖放离开：仅在真正离开面板时取消高亮
	const handleDragLeave = useCallback((event: React.DragEvent) => {
		if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
			return;
		}
		setDropActive(false);
	}, []);

	// 落点：解析绝对路径后按 .vsix 安装；非 .vsix 或路径不可解析时如实提示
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

/** 市场列表按排序键重排（输入框 @sort: 与菜单二选一生效；菜单优先） */
const sortedMarketItems = useMemo(
	() => (sortBy ? sortExtensionItems(market.items, sortBy) : market.items),
	[market.items, sortBy]
);

// 查询解析：@sort:/@installed 语法拆出关键词与排序（市场分区生效）
const parsedQuery = useMemo(() => parseExtensionsQuery(panel.query), [panel.query]);

/** 菜单排序展示值（null 归一为 undefined 供分区 props 类型） */
const sortProp = sortBy ?? undefined;

	// 齿轮菜单打开：记录扩展 id 与坐标（已装条目同时登记注册表项供菜单态判定）
	const openManage = useCallback(
		(id: string, x: number, y: number) => {
			const item = installed.items.find((it) => it.id === id) ?? null;
			setManageMenu({ id, x, y, item });
		},
		[installed.items]
	);

	// 齿轮菜单关闭
	const closeManage = useCallback(() => {
		setManageMenu(null);
	}, []);

	// 排序菜单打开
	const openSortMenu = useCallback((x: number, y: number) => {
		setSortMenu({ x, y });
	}, []);

	// 排序菜单关闭
	const closeSortMenu = useCallback(() => {
		setSortMenu(null);
	}, []);

	// 排序选择（菜单项点击）
	const pickSort = useCallback((key: ExtensionsSortBy) => {
		setSortBy(key);
	}, []);

	// 清除排序
	const clearSort = useCallback(() => {
		setSortBy(null);
	}, []);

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
								onCancelRemove={panel.cancelRemove}
								onConfirmRemove={panel.confirmRemove}
								onOpenManage={openManage}
							/>
						) : (
							<ExtensionsMarketSection
								items={sortedMarketItems}
								loading={market.loading}
								error={market.error}
								hasQuery={parsedQuery.text.length > 0}
								busyId={panel.busyId}
								progress={installed.progress}
								installedVersionOf={installed.versionOf}
								sortBy={sortProp}
								onOpenSortMenu={openSortMenu}
								t={t}
								onRetry={market.retry}
								onOpen={panel.openDetail}
								onInstall={panel.installFromMarket}
								onOpenManage={openManage}
							/>
						)}
					</div>
				</>
			)}
			{dropActive ? <div className="ref-extensions-drop-hint">{t('extensions.dropVsixHint')}</div> : null}

			{/* 齿轮 Manage 菜单（已装：启停/卸载/复制；市场：复制） */}
			{manageMenu ? (
				<ExtensionsManageMenu
					x={manageMenu.x}
					y={manageMenu.y}
					isInstalled={manageMenu.item != null}
					enabled={manageMenu.item?.enabled ?? false}
					isBuiltin={manageMenu.item?.isBuiltin === true}
					isCrashed={manageMenu.item?.status === 'crashed'}
					version={manageMenu.item?.version ?? ''}
					t={t}
					actions={{
						extId: manageMenu.id,
						onToggleEnabled: () => {
							const item = manageMenu.item;
							if (item) {
								panel.toggleEnabled(item);
							}
						},
						onRequestRemove: () => {
							if (manageMenu.item) {
								panel.requestRemove(manageMenu.id);
							}
						},
					}}
					onClose={closeManage}
				/>
			) : null}

			{/* 排序菜单（官方 Sort By 四项） */}
			{sortMenu ? (
				<ExtensionsSortMenu
					x={sortMenu.x}
					y={sortMenu.y}
					sortBy={sortBy}
					t={t}
					onPick={pickSort}
					onClear={clearSort}
					onClose={closeSortMenu}
				/>
			) : null}
		</div>
	);
});
