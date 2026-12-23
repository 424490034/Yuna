/**
 * read 结果 Markdown 单元：懒加载聊天 Markdown 渲染器，避免工具卡首帧静态引入重包。
 */

import { lazy, Suspense } from 'react';

/** 懒加载 ChatMarkdown（命名导出转为默认导出） */
const ChatMarkdown = lazy(() =>
	import('./ChatMarkdown').then((module) => ({ default: module.ChatMarkdown })),
);

/** read Markdown 单元 props */
export interface ReadMarkdownUnitProps {
	/** Markdown 原文 */
	content: string;
}

/** read Markdown 单元：仅渲染 Markdown 正文，容器样式由共享 result 类承担 */
export function ReadMarkdownUnit({ content }: ReadMarkdownUnitProps) {
	return (
		<div className="ref-result-card-markdown">
			<Suspense fallback={null}>
				<ChatMarkdown content={content} />
			</Suspense>
		</div>
	);
}
