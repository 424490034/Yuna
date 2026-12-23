/**
 * ExtensionsPaneChrome — 扩展面板的工具栏与详情视图（Phase 5）。
 *
 * 工具栏：搜索框 + [已安装|市场] 分段切换 + 生效市场源展示。
 * 详情视图：返回条 + 元信息 + 安装/卸载动作 + README 原文（滚动）。
 */
import { IconArrowLeft } from '../common/icons';
import { ExtensionCodicon } from './ExtensionCodicon';
import { ExtensionIcon } from './extensionIcon';
import { ExtensionsLoading } from './ExtensionsPaneParts';
import { formatInstallCount, formatRating, isFieldPresent } from './extensionsListCore';
import type { ExtDetail } from '../../extensions/extensionsClient';
import type { TFunction } from '../../i18n';
import type { ExtensionsSection } from '../../extensions/hooks/useExtensionsPanel';

/** 面板工具栏（搜索 + 分区切换 + 市场源） */
export function ExtensionsToolbar({
	section,
	query,
	installedCount,
	marketplaceUrl,
	t,
	onSectionChange,
	onQueryChange,
}: {
	section: ExtensionsSection;
	query: string;
	installedCount: number;
	marketplaceUrl: string;
	t: TFunction;
	onSectionChange: (section: ExtensionsSection) => void;
	onQueryChange: (query: string) => void;
}) {
	return (
		<div className="ref-extensions-toolbar">
			<input
				type="text"
				className="ref-extensions-search"
				placeholder={t('extensions.searchPlaceholder')}
				aria-label={t('extensions.searchPlaceholder')}
				value={query}
				onChange={(event) => onQueryChange(event.target.value)}
			/>
			<div className="ref-extensions-tabs" role="tablist" aria-label={t('extensions.title')}>
				<button
					type="button"
					role="tab"
					aria-selected={section === 'installed'}
					className={`ref-extensions-tab ${section === 'installed' ? 'is-active' : ''}`}
					onClick={() => onSectionChange('installed')}
				>
					{t('extensions.tabInstalled')}
					{installedCount > 0 ? ` (${installedCount})` : ''}
				</button>
				<button
					type="button"
					role="tab"
					aria-selected={section === 'market'}
					className={`ref-extensions-tab ${section === 'market' ? 'is-active' : ''}`}
					onClick={() => onSectionChange('market')}
				>
					{t('extensions.tabMarket')}
				</button>
			</div>
			{marketplaceUrl ? (
				<div className="ref-extensions-source" title={marketplaceUrl}>
					{t('extensions.marketplaceSource')}: {marketplaceUrl}
				</div>
			) : null}
		</div>
	);
}

/** 扩展详情视图 */
export function ExtensionsDetailSection({
	detail,
	loading,
	installedVersion,
	busy,
	t,
	onBack,
	onInstall,
	onUninstall,
}: {
	detail: ExtDetail | null;
	loading: boolean;
	installedVersion: string | null;
	busy: boolean;
	t: TFunction;
	onBack: () => void;
	onInstall: () => void;
	onUninstall: () => void;
}) {
	return (
		<div className="ref-extensions-detail">
			<div className="ref-extensions-detail-bar">
				<button
					type="button"
					className="ref-extensions-icon-btn"
					title={t('extensions.back')}
					aria-label={t('extensions.back')}
					onClick={onBack}
				>
					<IconArrowLeft />
				</button>
				<span className="ref-extensions-detail-title">{detail?.displayName ?? detail?.name ?? ''}</span>
			</div>
			{loading ? (
				<ExtensionsLoading text={t('extensions.loading')} />
			) : detail ? (
				<>
					{/* 详情头部（官方 extensionEditor 头部结构：图标 + 名称 + publisher/蓝勾/安装量/评分/版本） */}
					<div className="ref-extensions-detail-head">
						<div className="ref-extensions-detail-icon">
							<ExtensionIcon iconUrl={detail.iconUrl} displayName={detail.displayName || detail.name} />
						</div>
						<div className="ref-extensions-detail-titlewrap">
							<span className="ref-extensions-detail-name">{detail.displayName || detail.name}</span>
							<span className="ref-extensions-detail-publisher">
								{detail.publisher}
								{detail.verified ? <ExtensionCodicon name="verified" className="ref-extensions-verified" /> : null}
							</span>
							<span className="ref-extensions-detail-stats">
								{/* 安装量（缺失降级隐藏） */}
								{typeof detail.installCount === 'number' && detail.installCount > 0 ? (
									<span className="ref-extensions-row-stat">
										<ExtensionCodicon name="cloudDownload" />
										{formatInstallCount(detail.installCount)}
									</span>
								) : null}
								{/* 评分（缺失降级隐藏） */}
								{formatRating(detail.rating) ? (
									<span className="ref-extensions-row-stat">
										<ExtensionCodicon name="starFull" />
										{formatRating(detail.rating)}
									</span>
								) : null}
								{isFieldPresent(detail.downloadCount) ? (
									<span className="ref-extensions-row-stat">{t('extensions.downloads')}: {detail.downloadCount}</span>
								) : null}
							</span>
						</div>
					</div>
					<div className="ref-extensions-detail-meta">
						<span>
							{t('extensions.publisher')}: {detail.publisher}
						</span>
						<span>
							{t('extensions.version')}: v{detail.version}
						</span>
						{detail.license ? (
							<span>
								{t('extensions.license')}: {detail.license}
							</span>
						) : null}
					</div>
					<div className="ref-extensions-detail-actions">
						{installedVersion ? (
							<button type="button" className="ref-extensions-btn is-danger" disabled={busy} onClick={onUninstall}>
								{t('extensions.uninstall')}
							</button>
						) : (
							<button type="button" className="ref-extensions-btn is-primary" disabled={busy} onClick={onInstall}>
								{t('extensions.install')}
							</button>
						)}
					</div>
					<div className="ref-extensions-detail-readme">
						{detail.readme ? detail.readme : t('extensions.readmeEmpty')}
					</div>
				</>
			) : null}
		</div>
	);
}
