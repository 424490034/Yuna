/**
 * SkillDetailDrawer — 市场技能详情抽屉（基础字段 + README + 翻译 + 安装）。
 * 范式：ref-builtin-drawer + getYunaRootPopupContainer；内容样式走 --void-* 令牌。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Drawer, Skeleton } from 'antd';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useI18n } from '../../../i18n';
import { useRequest } from '../../../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { getYunaRootPopupContainer } from '../../../utils/yunaPopupContainer';
import { useMarketTranslate, type MarketTranslateLocale } from './marketTranslate';
import type { MarketSkillItem } from '../SkillMarketView';

/** 详情接口返回的技能详情 */
interface SkillDetail {
	/** 唯一 slug */
	slug: string;
	/** 展示名 */
	name: string;
	/** 描述 */
	description: string;
	/** 版本 */
	version: string;
	/** 作者 */
	author?: string;
	/** 来源 */
	source: MarketSkillItem['source'];
	/** README 正文 */
	readme?: string;
	/** README 来源标记 */
	readmeSource: 'remote' | 'none';
}

/** 详情接口请求体 */
interface SkillDetailRequest {
	/** 来源 */
	source: MarketSkillItem['source'];
	/** slug */
	slug: string;
	/** 安装标识 */
	installIdentifier: string;
	/** 名称 */
	name: string;
	/** 描述 */
	description: string;
	/** 版本 */
	version: string;
	/** 作者 */
	author?: string;
}

/** 详情接口响应 */
interface SkillDetailResponse {
	/** 固定成功 */
	ok: true;
	/** 详情 */
	detail: SkillDetail;
}

/** 抽屉入参 */
export interface SkillDetailDrawerProps {
	/** 是否打开 */
	open: boolean;
	/** 市场条目 */
	item: MarketSkillItem | null;
	/** 是否已安装 */
	installed?: boolean;
	/** 是否安装中 */
	installing?: boolean;
	/** 安装回调 */
	onInstall?: () => void;
	/** 关闭回调 */
	onClose: () => void;
	/** 是否展示安装按钮（精选条目无安装标识时关闭） */
	installable?: boolean;
	/** 是否跳过详情接口（仅展示入参基础字段） */
	skipDetail?: boolean;
	/** 打开外链回调（精选条目保留外链） */
	onOpenExternal?: () => void;
}

/** 语种切换顺序 */
const LOCALE_OPTIONS: MarketTranslateLocale[] = ['origin', 'zh-CN', 'en'];

/** 技能详情抽屉 */
export function SkillDetailDrawer(props: SkillDetailDrawerProps) {
	const {
		open,
		item,
		installed = false,
		installing = false,
		onInstall,
		onClose,
		installable = true,
		skipDetail = false,
		onOpenExternal,
	} = props;
	const { t } = useI18n();
	// info 远程详情（失败保持 null，展示入参基础字段）
	const [detail, setDetail] = useState<SkillDetail | null>(null);
	// info 详情加载中
	const [loading, setLoading] = useState(false);
	// info 抽屉内独立翻译状态（仅影响展示，不修改原始数据）
	const { locale, setLocale, translating, translateText } = useMarketTranslate();

	// info 详情请求体
	const requestBody = useMemo<SkillDetailRequest | null>(
		() =>
			item
				? {
						source: item.source,
						slug: item.slug,
						installIdentifier: item.installIdentifier,
						name: item.name,
						description: item.description,
						version: item.version,
						author: item.author,
					}
				: null,
		[item],
	);

	// info 详情接口（手动触发）
	const [, fetchDetail] = useRequest<SkillDetailResponse, SkillDetailRequest>(
		{ url: NodeIPCServerUrl.SkillManagerDetail, method: 'post' },
		{ manual: true },
	);

	// info 打开时拉取详情；关闭/切换条目时丢弃过期响应
	useEffect(() => {
		if (!open || !item || !requestBody || skipDetail) {
			setDetail(null);
			setLoading(false);
			return;
		}
		let cancelled = false;
		setDetail(null);
		setLoading(true);
		void fetchDetail({ data: requestBody })
			.then((response) => {
				if (!cancelled) {
					setDetail(response.data?.detail ?? null);
				}
			})
			.catch(() => {
				// info 详情失败静默降级为基础字段
				if (!cancelled) {
					setDetail(null);
				}
			})
			.finally(() => {
				if (!cancelled) {
					setLoading(false);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [open, item, requestBody, skipDetail, fetchDetail]);

	// info 展示基准：远程详情优先，缺失回落入参条目
	const base = detail ?? item;
	// info 原始展示文本（翻译不写回原始数据）
	const rawName = base?.name ?? '';
	const rawDescription = base?.description ?? '';
	const rawReadme = detail?.readme ?? '';
	// info 译文展示文本（miss 自动回落原文）
	const displayName = translateText('detail:name', rawName);
	const displayDescription = translateText('detail:description', rawDescription);
	const displayReadme = translateText('detail:readme', rawReadme);

	/** 语种按钮文案 */
	const localeLabel = useCallback(
		(value: MarketTranslateLocale) => {
			if (value === 'origin') {
				return t('market.translate.origin');
			}
			return value === 'zh-CN' ? t('market.translate.zh') : t('market.translate.en');
		},
		[t],
	);

	/** 安装按钮文案 */
	const installLabel = installed
		? t('market.detail.installed')
		: installing
			? t('market.detail.installing')
			: t('market.detail.install');

	// info 抽屉底部操作：关闭 + 可选外链/安装
	const footer = (
		<div className="ref-market-detail-footer">
			<Button onClick={onClose}>{t('market.detail.close')}</Button>
			<div className="ref-market-detail-footer-actions">
				{onOpenExternal ? (
					<Button onClick={onOpenExternal}>{t('market.detail.openExternal')}</Button>
				) : null}
				{installable ? (
					<Button
						type="primary"
						loading={installing}
						disabled={installed || !onInstall}
						onClick={onInstall}
					>
						{installLabel}
					</Button>
				) : null}
			</div>
		</div>
	);

	return (
		<Drawer
			open={open}
			title={t('market.detail.title')}
			size={640}
			destroyOnHidden
			onClose={onClose}
			getContainer={getYunaRootPopupContainer}
			rootClassName="ref-builtin-drawer ref-market-detail-drawer"
			footer={footer}
			extra={
				<div className="ref-market-detail-lang" role="group" aria-label={t('market.translate.action')}>
					{LOCALE_OPTIONS.map((value) => (
						<button
							key={value}
							type="button"
							className={`ref-market-detail-lang-btn ${locale === value ? 'is-active' : ''}`}
							aria-pressed={locale === value}
							onClick={() => setLocale(value)}
						>
							{localeLabel(value)}
						</button>
					))}
					{translating ? <span className="ref-market-detail-lang-pending">…</span> : null}
				</div>
			}
		>
			{base ? (
				<div className="ref-market-detail-body">
					<header className="ref-market-detail-head">
						<h2 className="ref-market-detail-name">{displayName}</h2>
						<div className="ref-market-detail-meta">
							<span className="ref-market-badge">{base.source}</span>
							{base.author ? (
								<span className="ref-market-detail-meta-item">
									{t('market.detail.author')}
									<span className="ref-market-detail-meta-value">{base.author}</span>
								</span>
							) : null}
							{base.version ? (
								<span className="ref-market-detail-meta-item">
									{t('market.detail.version')}
									<span className="ref-market-detail-meta-value">{base.version}</span>
								</span>
							) : null}
						</div>
					</header>
					<p className="ref-market-detail-desc">{displayDescription}</p>
					{loading ? (
						<Skeleton active paragraph={{ rows: 3 }} />
					) : detail?.readmeSource === 'remote' && rawReadme ? (
						<section className="ref-market-detail-section">
							<h3 className="ref-market-detail-section-title">README</h3>
							<div className="ref-md-root ref-market-detail-readme">
								<ReactMarkdown remarkPlugins={[remarkGfm]}>{displayReadme}</ReactMarkdown>
							</div>
						</section>
					) : (
						<p className="ref-market-detail-readme-empty">{t('market.detail.readmeEmpty')}</p>
					)}
				</div>
			) : null}
		</Drawer>
	);
}
