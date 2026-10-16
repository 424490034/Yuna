/**
 * ExtensionsPaneParts — 扩展面板的行/详情/状态子组件（Phase 5）。
 *
 * 纯展示组件：不发起请求、不持有业务状态，交互一律通过回调上抛给面板根组件。
 */
import { IconDownload, IconTrash } from '../common/icons';
import type { ExtInstallProgress, ExtRegistryItem, ExtSearchItem } from '../../extensions/extensionsClient';
import type { TFunction } from '../../i18n';

/** 空态提示 */
export function ExtensionsEmpty({ text }: { text: string }) {
	return <div className="ref-extensions-empty">{text}</div>;
}

/** 加载态（居中卡片，与设置页获取参数时同款） */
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

/** 安装进度条（无总长度时仅展示不确定态条纹） */
export function ExtensionsProgress({ progress }: { progress: ExtInstallProgress }) {
	const total = progress.total ?? 0;
	const percent = total > 0 ? Math.min(100, Math.floor(((progress.received ?? 0) / total) * 100)) : 0;
	return (
		<div
			className="ref-extensions-progress"
			role="progressbar"
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={percent}
			aria-busy="true"
		>
			<span className="ref-extensions-progress-fill" style={{ width: `${percent}%` }} />
		</div>
	);
}

/** 已安装扩展行 */
export function InstalledExtensionRow({
	item,
	busy,
	pendingRemove,
	t,
	onToggle,
	onRequestRemove,
	onCancelRemove,
	onConfirmRemove,
}: {
	item: ExtRegistryItem;
	busy: boolean;
	pendingRemove: boolean;
	t: TFunction;
	onToggle: () => void;
	onRequestRemove: () => void;
	onCancelRemove: () => void;
	onConfirmRemove: () => void;
}) {
	const displayName = item.id.split('.').slice(1).join('.') || item.id;
	return (
		<div className={`ref-extensions-row ${item.enabled ? '' : 'is-disabled'}`} data-ext-id={item.id}>
			<div className="ref-extensions-row-main">
				<span className="ref-extensions-row-name">{displayName}</span>
				<span className="ref-extensions-row-meta">
					{item.id.split('.')[0]} · v{item.version}
				</span>
			</div>
			{item.status === 'crashed' ? (
				<span className="ref-extensions-badge is-danger">{t('extensions.crashedBadge')}</span>
			) : !item.enabled ? (
				<span className="ref-extensions-badge">{t('extensions.disabledBadge')}</span>
			) : null}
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
			<div className="ref-extensions-row-actions">
				<button type="button" className="ref-extensions-btn" disabled={busy} onClick={onToggle}>
					{item.status === 'crashed'
						? t('extensions.restart')
						: item.enabled
							? t('extensions.disable')
							: t('extensions.enable')}
				</button>
				{/* info 内置扩展随应用分发、产物不可删除，不提供卸载入口（与 VS Code 一致） */}
				{item.isBuiltin ? null : (
					<button
						type="button"
						className="ref-extensions-icon-btn"
						title={t('extensions.uninstall')}
						aria-label={t('extensions.uninstall')}
						disabled={busy}
						onClick={onRequestRemove}
					>
						<IconTrash />
					</button>
				)}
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

/** 市场扩展行 */
export function MarketExtensionRow({
	item,
	installedVersion,
	busy,
	progress,
	t,
	onOpen,
	onInstall,
}: {
	item: ExtSearchItem;
	installedVersion: string | null;
	busy: boolean;
	progress: ExtInstallProgress | null;
	t: TFunction;
	onOpen: () => void;
	onInstall: () => void;
}) {
	return (
		<div className="ref-extensions-row" data-ext-id={item.id}>
			<button type="button" className="ref-extensions-row-main ref-extensions-row-main--clickable" onClick={onOpen}>
				<span className="ref-extensions-row-name">{item.displayName || item.name}</span>
				<span className="ref-extensions-row-meta">
					{item.publisher} · v{item.version}
					{item.description ? ` · ${item.description}` : ''}
				</span>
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
			</div>
			{progress ? <ExtensionsProgress progress={progress} /> : null}
		</div>
	);
}


