/**
 * web_search 专用结果卡：提供方与来源数、模型徽标、来源列表与用量。
 *
 * 只渲染工具结果中真实存在的字段，缺失即隐藏；无来源时给出明确空态。
 * 来源默认最多展示 5 条，超出部分折叠。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import type { WebSearchDetails, WebSearchSource } from '../../utils/webSearchDetails';
import {
	formatProviderLabel,
	formatSourceDomain,
	formatSourceMeta,
	formatSourceTitle,
	usageFields,
} from '../../utils/webSearchFormat';

/** 来源默认可见条数 */
const DEFAULT_VISIBLE_SOURCES = 5;

interface Props {
	/** 归一化后的搜索详情 */
	details: WebSearchDetails;
	/** 来源可见条数上限，默认 5 条 */
	visibleSourceLimit?: number;
}

/** 渲染单条来源（标题可外开，域名与摘要按真实字段展示） */
function WebSearchSourceRow({ source }: { source: WebSearchSource }) {
	const domain = formatSourceDomain(source.url);
	const title = formatSourceTitle(source);
	const meta = formatSourceMeta(source);
	return (
		<li className="ref-web-search-source">
			<span className="ref-web-search-source-badge" aria-hidden>
				{domain ? domain.charAt(0).toUpperCase() : '?'}
			</span>
			<div className="ref-web-search-source-main">
				{source.url ? (
					<a
						className="ref-web-search-source-title"
						href={source.url}
						target="_blank"
						rel="noopener noreferrer"
						title={source.url}
					>
						{title}
					</a>
				) : (
					<span className="ref-web-search-source-title">{title}</span>
				)}
				{meta ? <span className="ref-web-search-source-meta">{meta}</span> : null}
				{source.snippet ? (
					<p className="ref-web-search-source-snippet">{source.snippet}</p>
				) : null}
			</div>
		</li>
	);
}

/** 网页搜索结果卡主体 */
export function AgentWebSearchCard({ details, visibleSourceLimit = DEFAULT_VISIBLE_SOURCES }: Props) {
	const { t } = useI18n();
	const [expanded, setExpanded] = useState(false);

	/** 可见上限归一化，避免非法值导致切片异常 */
	const limit = useMemo(
		() => Math.max(1, Math.floor(visibleSourceLimit)),
		[visibleSourceLimit],
	);
	/** 来源总数 */
	const total = details.sources.length;
	/** 是否存在被折叠的来源 */
	const hasMore = total > limit;
	/** 当前可见来源 */
	const visibleSources = expanded ? details.sources : details.sources.slice(0, limit);
	/** 折叠隐藏条数 */
	const hiddenCount = total - limit;

	/** 提供方展示名 */
	const providerLabel = formatProviderLabel(details.provider);
	/** 来源计数文案 */
	const countText =
		total === 1
			? t('agent.webSearch.sourceCountOne', { count: total })
			: t('agent.webSearch.sourceCountMany', { count: total });
	/** 头部元信息：提供方 · 来源数 */
	const metaText = [providerLabel, countText]
		.filter((part): part is string => Boolean(part))
		.join(' · ');

	/** 用量展示项 */
	const usageItems = useMemo(() => usageFields(details.usage), [details.usage]);
	/** 用量文案：按真实字段拼接 */
	const usageText = useMemo(
		() =>
			usageItems
				.map((item) => t(`agent.webSearch.usage.${item.field}`, { count: item.value }))
				.join(' · '),
		[usageItems, t],
	);
	/** 模型徽标悬停说明：模型 · 提供方 · 鉴权 */
	const modelTitle = [details.model, providerLabel, details.authMode]
		.filter((part): part is string => Boolean(part))
		.join(' · ');

	/** 折叠/展开来源切换（节流：仅本地状态翻转） */
	const onToggle = useCallback(() => setExpanded((value) => !value), []);

	if (details.error && total === 0) {
		return (
			<div className="ref-web-search-card">
				<div className="ref-web-search-head">
					<span className="ref-web-search-meta">{metaText}</span>
				</div>
				<p className="ref-web-search-error">{details.error}</p>
			</div>
		);
	}

	return (
		<div className="ref-web-search-card">
			<div className="ref-web-search-head">
				<span className="ref-web-search-meta">{metaText}</span>
				{details.model ? (
					<span className="ref-web-search-model" title={modelTitle}>
						{details.model}
					</span>
				) : null}
			</div>
			{usageText ? <div className="ref-web-search-usage">{usageText}</div> : null}
			{details.answer ? <p className="ref-web-search-answer">{details.answer}</p> : null}
			{total > 0 ? (
				<>
					<ul className="ref-web-search-sources">
						{visibleSources.map((source, index) => (
							<WebSearchSourceRow
								key={`${source.url ?? source.title ?? 'source'}-${index}`}
								source={source}
							/>
						))}
					</ul>
					{hasMore ? (
						<button
							type="button"
							className="ref-web-search-toggle"
							aria-expanded={expanded}
							onClick={onToggle}
						>
							{expanded
								? t('agent.webSearch.collapseSources')
								: t('agent.webSearch.expandSources', { count: hiddenCount })}
						</button>
					) : null}
				</>
			) : (
				<p className="ref-web-search-empty">{t('agent.webSearch.emptySources')}</p>
			)}
		</div>
	);
}
