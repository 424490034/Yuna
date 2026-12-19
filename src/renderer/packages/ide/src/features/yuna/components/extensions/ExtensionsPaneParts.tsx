/**
 * ExtensionsPaneParts — 扩展面板的行/详情/状态子组件。
 *
 * 列表项结构对照官方模板：48px 图标 + 名称粗体 + 安装量/评分（缺数据降级隐藏）+
 * publisher（蓝勾）+ 版本 + 描述单行截断 + hover 显操作列（齿轮 Manage 菜单）；
 * 禁用行 is-disabled 半透明；行高 72px。
 */
import { IconDownload } from '../common/icons';
import { ExtensionCodicon } from './ExtensionCodicon';
import { ExtensionIcon } from './extensionIcon';
import { ExtensionsProgress } from './ExtensionsProgress';
import { formatInstallCount, formatRating, isFieldPresent, splitExtensionId } from './extensionsListCore';
import type { ExtInstallProgress, ExtRegistryItem, ExtSearchItem } from '../../extensions/extensionsClient';
import type { TFunction } from '../../i18n';

/** 空态提示 */
export function ExtensionsEmpty({ text }: { text: string }) {
	return <div className="ref-extensions-empty">{text}</div>;
}

/** 加载态（居中卡片，与设置页获取参数时相同） */
export function ExtensionsLoading({ text }: { text: string }) {
	return (
		<div className="ref-extensions-loading" role="status" aria-live="polite">
			<span className="ref-settings-open-loading-spinner" aria-hidden />
			<span>{text}</span>
		</div>
	);
}

/** 失败态提示条（带重试） */
export function ExtensionsErrorBar({
	text,
	retryLabel,
	onRetry,
}: {
	text: string;
	retryLabel: string;
	onRetry?: () => void;
}) {
	return (
		<div className="ref-extensions-error" role="alert">
			<span className="ref-extensions-error-text">{text}</span>
			{onRetry ? (
				<button type="button" className="ref-extensions-link" onClick={onRetry}>
					{retryLabel}
				</button>
			) : null}
		</div>
	);
}

/** 已安装扩展行（72px 结构：图标 + 详情 + 齿轮动作列；启停/卸载经齿轮 Manage 菜单） */
export function InstalledExtensionRow({
	item,
	busy,
	pendingRemove,
	t,
	onCancelRemove,
	onConfirmRemove,
	onOpenManage,
}: {
	item: ExtRegistryItem;
	busy: boolean;
	pendingRemove: boolean;
	t: TFunction;
	onCancelRemove: () => void;
	onConfirmRemove: () => void;
	onOpenManage: (x: number, y: number) => void;
}) {
	// publisher.name 拆分（展示名取 name 段，publisher 行展示）
	const { publisher, name } = splitExtensionId(item.id);
	return (
		<div className={`ref-extensions-row ${item.enabled ? '' : 'is-disabled'}`} data-ext-id={item.id}>
			<div className="ref-extensions-row-icon">
				<ExtensionIcon local={item} displayName={name || item.id} />
			</div>
			<div className="ref-extensions-row-main">
				<span className="ref-extensions-row-name">{name}</span>
				{item.status === 'crashed' ? (
					<span className="ref-extensions-badge is-danger">{t('extensions.crashedBadge')}</span>
				) : !item.enabled ? (
					<span className="ref-extensions-badge">{t('extensions.disabledBadge')}</span>
				) : null}
				<span className="ref-extensions-row-meta">
					{publisher} · v{item.version}
				</span>
				{/* info 兼容状态如实呈现：引擎不兼容 / 无可用宿主为硬失败，需放行 API 提案为提示 */}
				{item.compat && !item.compat.engineCompatible ? (
					<span className="ref-extensions-badge is-danger">{t('extensions.compat.engineIncompatible')}</span>
				) : null}
				{item.compat?.hostKind === 'unavailable' ? (
					<span className="ref-extensions-badge is-danger">{t('extensions.compat.noHost')}</span>
				) : null}
				{item.compat && item.compat.proposedApisRequired.length > 0 && item.compat.proposedApisGranted.length === 0 ? (
					<span className="ref-extensions-badge">{t('extensions.compat.proposedApi')}</span>
				) : null}
			</div>
			<div className="ref-extensions-row-actions">
				<button
					type="button"
					className="ref-extensions-icon-btn"
					title={t('extensions.manage')}
					aria-label={t('extensions.manage')}
					disabled={busy}
					onClick={(e) => {
						const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
						onOpenManage(rect.left, rect.bottom + 4);
					}}
				>
					<ExtensionCodicon name="gear" />
				</button>
			</div>
			{pendingRemove ? (
				<div className="ref-extensions-confirm">
					<span>{t('extensions.confirmUninstall')}</span>
					<div className="ref-extensions-row-actions">
						<button type="button" className="ref-extensions-btn" onClick={onCancelRemove}>
							{t('extensions.cancel')}
						</button>
						<button
							type="button"
							className="ref-extensions-btn is-danger"
							disabled={busy}
							onClick={onConfirmRemove}
						>
							{t('extensions.confirm')}
						</button>
					</div>
				</div>
			) : null}
		</div>
	);
}

/** 市场扩展行（72px 结构：图标 + 名称/安装量/评分 + publisher/蓝勾 + 描述 + 安装/齿轮） */
export function MarketExtensionRow({
	item,
	installedVersion,
	busy,
	progress,
	t,
	onOpen,
	onInstall,
	onOpenManage,
}: {
	item: ExtSearchItem;
	installedVersion: string | null;
	busy: boolean;
	progress: ExtInstallProgress | null;
	t: TFunction;
	onOpen: () => void;
	onInstall: () => void;
	onOpenManage: (x: number, y: number) => void;
}) {
	// 字段降级判定：安装量/评分/蓝勾市场数据缺失时隐藏该元素（UI 结构不变）
	const installText =
		typeof item.installCount === 'number' && item.installCount > 0 ? formatInstallCount(item.installCount) : null;
	const ratingText = formatRating(item.rating);
	const verified = item.verified === true;
	return (
		<div className="ref-extensions-row" data-ext-id={item.id}>
			<div className="ref-extensions-row-icon">
				<ExtensionIcon iconUrl={item.iconUrl} displayName={item.displayName || item.name} />
			</div>
			<button
				type="button"
				className="ref-extensions-row-main ref-extensions-row-main--clickable"
				onClick={onOpen}
			>
				<span className="ref-extensions-row-name">{item.displayName || item.name}</span>
				<span className="ref-extensions-row-stats">
					{/* 安装量（云图标 + 数字；缺失隐藏） */}
					{installText ? (
						<span className="ref-extensions-row-stat">
							<ExtensionCodicon name="cloudDownload" />
							{installText}
						</span>
					) : null}
					{/* 评分（星形 + 数字；缺失隐藏） */}
					{ratingText ? (
						<span className="ref-extensions-row-stat">
							<ExtensionCodicon name="starFull" />
							{ratingText}
						</span>
					) : null}
				</span>
				<span className="ref-extensions-row-meta">
					{item.publisher}
					{verified ? <ExtensionCodicon name="verified" className="ref-extensions-verified" /> : null}
					{isFieldPresent(item.version) ? ` · v${item.version}` : ''}
				</span>
				{isFieldPresent(item.description) ? (
					<span className="ref-extensions-row-desc">{item.description}</span>
				) : null}
			</button>
			<div className="ref-extensions-row-actions">
				{installedVersion ? (
					<span className="ref-extensions-badge is-ok">{t('extensions.installed')}</span>
				) : (
					<button
						type="button"
						className="ref-extensions-icon-btn"
						title={t('extensions.install')}
						aria-label={t('extensions.install')}
						aria-busy={busy}
						disabled={busy}
						onClick={onInstall}
					>
						<IconDownload />
					</button>
				)}
				<button
					type="button"
					className="ref-extensions-icon-btn"
					title={t('extensions.manage')}
					aria-label={t('extensions.manage')}
					onClick={(e) => {
						const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
						onOpenManage(rect.left, rect.bottom + 4);
					}}
				>
					<ExtensionCodicon name="gear" />
				</button>
			</div>
			{progress ? <ExtensionsProgress progress={progress} /> : null}
		</div>
	);
}
