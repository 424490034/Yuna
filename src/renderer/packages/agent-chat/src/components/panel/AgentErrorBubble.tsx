/**
 * AgentErrorBubble — 错误气泡正文渲染。
 *
 * 有结构化错误信息时先给出规范类别标题、额度/限流重置提示与处置建议；
 * 正文超过 8 行时折叠并显示展开入口；无结构化信息时仅原样展示正文。
 * 此处承载 transcript 完整错误（8 行），失败轮摘要横幅另由 AgentErrorBanner（4 行）负责。
 * 外层根样式由调用方提供（ref-md-root ref-md-root--chat-error）。
 */

import { useCallback, useMemo, useState } from 'react';

import { defaultT, useI18nOptional } from '../../i18n';
import { describeChatError } from '../../i18n/translateChatError';
import type { ChatMessageErrorInfo } from '../../types/threadTypes';
import { splitErrorBubbleLines } from './errorBubbleLines';

/** 错误气泡入参 */
export interface AgentErrorBubbleProps {
	/** 错误原文 */
	content: string;
	/** 失败轮结构化错误信息（缺省时不做类别推断） */
	error?: ChatMessageErrorInfo;
}

/** 渲染错误气泡的类别标题、正文与折叠入口 */
export function AgentErrorBubble({ content, error }: AgentErrorBubbleProps) {
	// info 禁止在无 Provider 的测试环境抛错：回退默认语言
	const i18n = useI18nOptional();
	const t = i18n?.t ?? defaultT;
	// info 折叠视图仅在原文变化时重算
	const view = useMemo(() => splitErrorBubbleLines(content), [content]);
	// info 类别标题 / 重置提示 / 处置建议仅在结构化错误变化时重算
	const presentation = useMemo(
		() => (error ? describeChatError({ error, detail: content }, t) : null),
		[error, content, t],
	);
	// info 展开态：默认折叠，点击提示后永久展开
	const [expanded, setExpanded] = useState(false);
	const handleExpand = useCallback(() => setExpanded(true), []);
	const showHint = view.collapsed && !expanded;

	return (
		<>
			{presentation && presentation.title ? (
				<div
					className={`ref-error-title ref-error-title--${presentation.tone}`}
					role="alert"
				>
					{presentation.title}
				</div>
			) : null}
			<div className="ref-error-body">{expanded ? content : view.visibleText}</div>
			{showHint ? (
				<button type="button" className="ref-error-more" onClick={handleExpand}>
					{t('errors.chatBubble.moreLines', { count: view.hiddenLines })}
				</button>
			) : null}
			{presentation && presentation.resetHint ? (
				<div className="ref-error-reset">{presentation.resetHint}</div>
			) : null}
			{presentation && presentation.hint ? (
				<div className="ref-error-hint">{presentation.hint}</div>
			) : null}
		</>
	);
}
