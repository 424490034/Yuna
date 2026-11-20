/**
 * ExtensionsPaneSections — 扩展面板「已安装 / 市场」两个列表分区。
 *
 * 只负责列表的空态、加载态、失败态与行渲染；数据与动作由面板根组件传入。
 * 市场分区支持 @sort:/@installed 查询语法与排序过滤菜单。
 */
import type { ExtInstallProgress, ExtRegistryItem, ExtSearchItem } from '../../extensions/extensionsClient';
import type { TFunction } from '../../i18n';
import type { ExtensionsSortBy } from './extensionsListCore';
import { ExtensionsEmpty, ExtensionsErrorBar, ExtensionsLoading, InstalledExtensionRow, MarketExtensionRow } from './ExtensionsPaneParts';

/** 已安装分区 props */
export interface ExtensionsInstalledSectionProps {
	items: ExtRegistryItem[];
	loading: boolean;
	error: string | null;
	keyword: string;
	busyId: string | null;
	pendingRemove: string | null;
	t: TFunction;
	onRetry: () => void;
	onCancelRemove: () => void;
	onConfirmRemove: (id: string) => void;
	/** 齿轮 Manage 菜单打开（视口坐标） */
	onOpenManage: (id: string, x: number, y: number) => void;
}

/** 已安装分区 */
export function ExtensionsInstalledSection({
	items,
	loading,
	error,
	keyword,
	busyId,
	pendingRemove,
	t,
	onRetry,
	onCancelRemove,
	onConfirmRemove,
	onOpenManage,
}: ExtensionsInstalledSectionProps) {
	if (error) {
		return <ExtensionsErrorBar text={error} retryLabel={t('extensions.retry')} onRetry={onRetry} />;
	}
	if (loading && items.length === 0) {
		return <ExtensionsLoading text={t('extensions.loading')} />;
	}
	if (items.length === 0) {
		// info 有关键词但无命中 → 「没有匹配」；否则是「尚未安装任何扩展」
		return <ExtensionsEmpty text={keyword ? t('extensions.emptySearch') : t('extensions.emptyInstalled')} />;
	}
	return (
		<>
			{items.map((item) => (
				<InstalledExtensionRow
					key={item.id}
					item={item}
					busy={busyId === item.id}
					pendingRemove={pendingRemove === item.id}
					t={t}
					onCancelRemove={onCancelRemove}
					onConfirmRemove={() => onConfirmRemove(item.id)}
					onOpenManage={(x, y) => onOpenManage(item.id, x, y)}
				/>
			))}
		</>
	);
}

/** 市场分区 props */
export interface ExtensionsMarketSectionProps {
	items: ExtSearchItem[];
	loading: boolean;
	error: string | null;
	hasQuery: boolean;
	busyId: string | null;
	progress: Record<string, ExtInstallProgress>;
	installedVersionOf: Map<string, string>;
	/** 当前排序键（菜单激活态展示） */
	sortBy?: ExtensionsSortBy;
	/** 排序过滤菜单打开 */
	onOpenSortMenu: (x: number, y: number) => void;
	t: TFunction;
	onRetry: () => void;
	onOpen: (id: string) => void;
	onInstall: (id: string, version: string) => void;
	onOpenManage: (id: string, x: number, y: number) => void;
}

/** 市场分区 */
export function ExtensionsMarketSection({
	items,
	loading,
	error,
	hasQuery,
	busyId,
	progress,
	installedVersionOf,
	sortBy,
	onOpenSortMenu,
	t,
	onRetry,
	onOpen,
	onInstall,
	onOpenManage,
}: ExtensionsMarketSectionProps) {
	if (error) {
		return <ExtensionsErrorBar text={error} retryLabel={t('extensions.retry')} onRetry={onRetry} />;
	}
	if (loading && items.length === 0) {
		return <ExtensionsLoading text={t('extensions.loading')} />;
	}
	if (items.length === 0) {
		return <ExtensionsEmpty text={hasQuery ? t('extensions.emptySearch') : t('extensions.emptyMarket')} />;
	}
	return (
		<>
			{/* 排序过滤入口（官方搜索框右侧 filter 按钮；激活排序键回显） */}
			<div className="ref-extensions-sortbar">
				<button
					type="button"
					className={`ref-extensions-sort-btn ${sortBy ? 'is-active' : ''}`}
					title={t('extensions.sortByLabel')}
					aria-label={t('extensions.sortByLabel')}
					onClick={(e) => {
						const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
						onOpenSortMenu(rect.left, rect.bottom + 4);
					}}
				>
					{sortBy
						? t(
								sortBy === 'installs'
									? 'extensions.sortByInstalls'
									: sortBy === 'rating'
										? 'extensions.sortByRating'
										: sortBy === 'name'
											? 'extensions.sortByName'
											: 'extensions.sortByPublishedDate'
							)
						: t('extensions.sortByLabel')}
				</button>
			</div>
			{items.map((item) => (
				<MarketExtensionRow
					key={item.id}
					item={item}
					installedVersion={installedVersionOf.get(item.id) ?? null}
					busy={busyId === item.id}
					progress={progress[item.id] ?? null}
					t={t}
					onOpen={() => onOpen(item.id)}
					onInstall={() => onInstall(item.id, item.version)}
					onOpenManage={(x, y) => onOpenManage(item.id, x, y)}
				/>
			))}
		</>
	);
}
