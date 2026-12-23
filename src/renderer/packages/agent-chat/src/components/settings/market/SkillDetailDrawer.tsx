/**
 * SkillDetailDrawer — 市场技能详情抽屉（基础字段 + README + 翻译 + 安装）。
 * 范式：设置页统一抽屉壳（自动挂窗口根并接入 Esc 栈）；内容样式走 --void-* 令牌。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Skeleton } from 'antd';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useI18n } from '../../../i18n';
import { useRequest } from '../../../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../../../vendor/renderer/packages/ide/src/consts/request';
import { SettingsOverlayDrawer } from '../SettingsOverlayShells';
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
	/** 平台 shell（README 外链走系统浏览器打开） */
	shell?: NonNullable<Window['yunaShell']> | null;
}

/** 语种切换顺序 */
const LOCALE_OPTIONS: MarketTranslateLocale[] = ['origin', 'zh-CN', 'en'];

/** README 单段翻译上限（与后端单条 4000 字符上限一致） */
const README_TRANSLATE_MAX_CHARS = 1500;

/**
 * 按行边界切分 README 为不超过上限的文本段。
 * 超长单行无法保留行边界时按上限硬切；分段拼接后可还原原文。
 */
export function splitReadmeSegments(
	text: string,
	maxChars: number = README_TRANSLATE_MAX_CHARS,
): string[] {
	if (!text) {
		return [];
	}
	const segments: string[] = [];
	const lines = text.split('\n');
	let current = '';
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index] + (index < lines.length - 1 ? '\n' : '');
		// info 超长单行：先冲刷当前段，再按上限硬切
		if (line.length > maxChars) {
			if (current) {
				segments.push(current);
				current = '';
			}
			for (let offset = 0; offset < line.length; offset += maxChars) {
				segments.push(line.slice(offset, offset + maxChars));
			}
			continue;
		}
		// info 优先在行边界处断开，保持 Markdown 结构尽量完整
		if (current && current.length + line.length > maxChars) {
			segments.push(current);
			current = '';
		}
		current += line;
	}
	if (current) {
		segments.push(current);
	}
	return segments;
}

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
		shell,
	} = props;
	const { t } = useI18n();
	// info 远程详情（失败保持 null，展示入参基础字段）
	const [detail, setDetail] = useState<SkillDetail | null>(null);
	// info 详情加载中
	const [loading, setLoading] = useState(false);
	// info 抽屉内独立翻译状态（仅影响展示，不修改原始数据）
	const { locale, setLocale, translating, translateText, getTranslationState } =
		useMarketTranslate();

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
	// info 远程描述与 README 重复时（部分来源把 README 塞进 description）：隐藏描述块，避免重复展示与重复翻译
	const descriptionDuplicatesReadme = useMemo(() => {
		if (!rawDescription || !rawReadme) {
			return false;
		}
		const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
		const description = normalize(rawDescription);
		if (description.length < 80) {
			return false;
		}
		return normalize(rawReadme).includes(description.slice(0, Math.min(description.length, 200)));
	}, [rawDescription, rawReadme]);
	const displayDescription = descriptionDuplicatesReadme
		? rawDescription
		: translateText('detail:description', rawDescription);
	// info README 按上限分段翻译（请求仍按段进行，超长单段由后端截断风险降至最低）
	const readmeSegments = useMemo(() => splitReadmeSegments(rawReadme), [rawReadme]);
	// info 分段译文与状态（状态用于区分在途/失败/完成，避免文本相等误报）
	const displayReadmeSegments = useMemo(
		() =>
			readmeSegments.map((segment, index) => {
				const key = `detail:readme:${index}`;
				return {
					original: segment,
					text: translateText(key, segment),
					state: getTranslationState(key, segment),
				};
			}),
		[readmeSegments, translateText, getTranslationState],
	);
	// info 各段最终文本一次性拼接后交给单个 Markdown 渲染，避免拆坏代码块/表格
	const displayReadme = useMemo(
		() => displayReadmeSegments.map((segment) => segment.text).join(''),
		[displayReadmeSegments],
	);
	// info README 整体翻译状态：在途优先于失败，完成后不展示提示
	const readmeStatus = useMemo<'pending' | 'failed' | null>(() => {
		if (displayReadmeSegments.some((segment) => segment.state === 'pending')) {
			return 'pending';
		}
		if (displayReadmeSegments.some((segment) => segment.state === 'failed')) {
			return 'failed';
		}
		return null;
	}, [displayReadmeSegments]);

	// info README 链接统一外开：有 shell 时走系统浏览器，避免当前 Electron 窗口被导航
	const markdownComponents = useMemo<Components>(
		() => ({
			a: ({ href, children }) => {
				const url = typeof href === 'string' ? href : '';
				const isExternal = /^(https?:\/\/|mailto:)/i.test(url);
				// info 非外链（相对路径/锚点）仅展示文本，阻止窗口内导航
				if (!isExternal) {
					return <span>{children}</span>;
				}
				if (shell) {
					return (
						<a
							href={url}
							onClick={(event) => {
								event.preventDefault();
								void shell.invoke('shell:openExternalUrl', url).catch(() => undefined);
							}}
						>
							{children}
						</a>
					);
				}
				// info 无 shell 时回退新窗口打开，杜绝当前窗口跳转
				return (
					<a href={url} target="_blank" rel="noreferrer">
						{children}
					</a>
				);
			},
		}),
		[shell],
	);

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

	/** 关闭抽屉：安装进行中禁止 Esc/遮罩中途关闭，避免安装结果无处回显 */
	const handleClose = useCallback(() => {
		if (!installing) {
			onClose();
		}
	}, [installing, onClose]);

	// info 抽屉底部操作：关闭 + 可选外链/安装
	const footer = (
		<div className="ref-market-detail-footer">
			<Button onClick={handleClose} disabled={installing}>
				{t('market.detail.close')}
			</Button>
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
		<SettingsOverlayDrawer
			open={open}
			title={t('market.detail.title')}
			size={640}
			onClose={handleClose}
			keyboard={!installing}
			maskClosable={!installing}
			closable={!installing}
			rootClassName="ref-market-detail-drawer"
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
					{descriptionDuplicatesReadme ? null : (
						<p className="ref-market-detail-desc">{displayDescription}</p>
					)}
					{loading ? (
						<Skeleton active paragraph={{ rows: 3 }} />
					) : detail?.readmeSource === 'remote' && rawReadme ? (
						<section className="ref-market-detail-section">
							<h3 className="ref-market-detail-section-title">README</h3>
							{/* info 整体状态提示位于 README 上方，不在分段之间插入提示或分隔线 */}
							{readmeStatus === 'pending' ? (
								<p className="ref-market-detail-readme-status">
									{t('market.detail.translating')}
								</p>
							) : null}
							{readmeStatus === 'failed' ? (
								<p className="ref-market-detail-readme-status">
									{t('market.detail.untranslated')}
								</p>
							) : null}
							<div className="ref-md-root ref-market-detail-readme">
								<ReactMarkdown
									remarkPlugins={[remarkGfm]}
									components={markdownComponents}
								>
									{displayReadme}
								</ReactMarkdown>
							</div>
						</section>
					) : (
						<p className="ref-market-detail-readme-empty">{t('market.detail.readmeEmpty')}</p>
					)}
				</div>
			) : null}
		</SettingsOverlayDrawer>
	);
}
