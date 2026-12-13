// 共享聊天正文渲染：基于 react-markdown + remark-gfm，支持注入思考块与工具卡渲染器
import { Fragment, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type {
	ChatUiAssistantPart,
	ChatUiThinkingPart,
	ChatUiToolGroupPart,
} from './types';

/** 正文渲染属性 */
export interface MarkdownProps {
	/** markdown 正文（未传 parts 时生效） */
	content: string;
	/** 追加到根节点的类名 */
	className?: string;
	/** 结构化内容块（传入时按块渲染，忽略 content） */
	parts?: ChatUiAssistantPart[];
	/** 思考块自定义渲染器（未注入时该块不渲染） */
	renderThinking?: (part: ChatUiThinkingPart) => ReactNode;
	/** 工具分组自定义渲染器（未注入时该块不渲染） */
	renderToolCard?: (group: ChatUiToolGroupPart) => ReactNode;
}

/** markdown 元素映射：统一补充外链属性与表格横向滚动容器 */
const MARKDOWN_COMPONENTS: Components = {
	// 链接统一新窗口打开并阻断来源携带
	a: ({ node: _node, ...props }) => (
		<a {...props} target="_blank" rel="noreferrer noopener" />
	),
	// 表格包裹横向滚动容器，避免窄容器内溢出
	table: ({ node: _node, ...props }) => (
		<div className="ref-md-table-scroll">
			<table {...props} />
		</div>
	),
	// 任务列表复选框保持只读展示
	input: ({ node: _node, ...props }) => (
		<input {...props} className="ref-md-task-checkbox" disabled />
	),
};

/** 单个内容块渲染：文本走 markdown，思考与工具块仅在有注入时渲染 */
function renderPart(
	part: ChatUiAssistantPart,
	index: number,
	renderThinking?: (part: ChatUiThinkingPart) => ReactNode,
	renderToolCard?: (group: ChatUiToolGroupPart) => ReactNode,
): ReactNode {
	// 文本块：交给 markdown 渲染器
	if (part.kind === 'text') {
		return (
			<ReactMarkdown key={part.id ?? `md-text-${index}`} remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
				{part.content}
			</ReactMarkdown>
		);
	}
	// 思考块：未注入渲染器时跳过
	if (part.kind === 'thinking') {
		if (!renderThinking) {
			return null;
		}
		return <Fragment key={part.id ?? `md-thinking-${index}`}>{renderThinking(part)}</Fragment>;
	}
	// 工具分组：未注入渲染器时跳过
	if (!renderToolCard) {
		return null;
	}
	return <Fragment key={part.id ?? `md-tool-${index}`}>{renderToolCard(part)}</Fragment>;
}

/** 正文渲染组件：纯展示，不持有任何宿主状态 */
export function Markdown({
	content,
	className,
	parts,
	renderThinking,
	renderToolCard,
}: MarkdownProps) {
	// 根节点类名：保留共享 markdown 语义类，附加宿主类名
	const rootClass = `ref-md-root yuna-chat-markdown${className ? ` ${className}` : ''}`;
	// 是否走结构化内容块渲染
	const hasParts = Array.isArray(parts) && parts.length > 0;
	return (
		<div className={rootClass}>
			{hasParts
				? parts.map((part, index) => renderPart(part, index, renderThinking, renderToolCard))
				: (
					<ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
						{content}
					</ReactMarkdown>
				)}
		</div>
	);
}
