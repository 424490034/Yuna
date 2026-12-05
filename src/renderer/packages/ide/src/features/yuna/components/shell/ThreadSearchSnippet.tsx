import { memo } from 'react';
import type { TFunction } from '../../i18n';
import type { ThreadSearchPreview } from '../../utils/threadSearchPreview';

/** 会话历史搜索片段渲染属性 */
export interface ThreadSearchSnippetProps {
	/** 预览数据（文本 + 高亮分段） */
	preview: ThreadSearchPreview;
	/** 外层样式类名 */
	className: string;
	/** 翻译函数（回退来源标签用） */
	t: TFunction;
}

/** 会话历史搜索片段：纯文本分段渲染，命中段使用 accent 高亮，不拼接 HTML */
export const ThreadSearchSnippet = memo(function ThreadSearchSnippet({
	preview,
	className,
	t,
}: ThreadSearchSnippetProps) {
	/** 回退来源标签：无正文片段时显式说明当前展示的是标题还是首条摘要 */
	const fallbackLabel =
		preview.kind === 'title' || preview.kind === 'titleFallback'
			? t('app.threadSearchFallbackTitle')
			: preview.kind === 'subtitle'
				? t('app.threadSearchFallbackFirstMessage')
				: undefined;
	return (
		<span className={className} title={preview.text}>
			{fallbackLabel ? <span className="ref-thread-search-fallback-label">{fallbackLabel}</span> : null}
			{preview.segments.map((segment) =>
				segment.match ? (
					<mark key={segment.start} className="ref-thread-search-hit">
						{segment.text}
					</mark>
				) : (
					<span key={segment.start}>{segment.text}</span>
				),
			)}
		</span>
	);
});
