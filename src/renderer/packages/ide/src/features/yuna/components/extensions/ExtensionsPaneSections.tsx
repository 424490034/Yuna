/**
 * ExtensionsPaneSections — 扩展面板「已安装 / 市场」两个列表分区（Phase 5）。
 *
 * 只负责列表的空态、加载态、失败态与行渲染；数据与动作由面板根组件传入。
 */
import type { ExtInstallProgress, ExtRegistryItem, ExtSearchItem } from '../../extensions/extensionsClient';
import type { TFunction } from '../../i18n';
import { ExtensionsEmpty, ExtensionsErrorBar, ExtensionsLoading, InstalledExtensionRow, MarketExtensionRow } from './ExtensionsPaneParts';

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
	onToggle,
	onRequestRemove,
	onCancelRemove,
	onConfirmRemove,
}: {
	items: ExtRegistryItem[];
	loading: boolean;
	error: string | null;
	keyword: string;
	busyId: string | null;
	pendingRemove: string | null;
	t: TFunction;
	onRetry: () => void;
	onToggle: (item: ExtRegistryItem) => void;
	onRequestRemove: (id: string) => void;
	onCancelRemove: () => void;
	onConfirmRemove: (id: string) => void;
}) {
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
					onToggle={() => onToggle(item)}
					onRequestRemove={() => onRequestRemove(item.id)}
					onCancelRemove={onCancelRemove}
					onConfirmRemove={() => onConfirmRemove(item.id)}
				/>
			))}
		</>
	);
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
	t,
	onRetry,
	onOpen,
	onInstall,
}: {
	items: ExtSearchItem[];
	loading: boolean;
	error: string | null;
	hasQuery: boolean;
	busyId: string | null;
	progress: Record<string, ExtInstallProgress>;
	installedVersionOf: Map<string, string>;
	t: TFunction;
	onRetry: () => void;
	onOpen: (id: string) => void;
	onInstall: (id: string, version: string) => void;
}) {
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
				/>
			))}
		</>
	);
}
