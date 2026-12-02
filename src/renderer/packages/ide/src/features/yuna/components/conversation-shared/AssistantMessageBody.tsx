// 助手消息正文外壳：统一 ref-msg-assistant-body 类与 --lazy 惰性变体，主/侧类名唯一出口
import type { ReactNode } from 'react';

export interface AssistantMessageBodyProps {
	/** 启用惰性布局变体（历史消息用，首屏行不启用） */
	lazy?: boolean;
	children: ReactNode;
}

/** 助手消息正文外壳：主/侧共用的类名唯一出口，内层内容由调用方组装 */
export function AssistantMessageBody({ lazy, children }: AssistantMessageBodyProps) {
	return (
		<div className={lazy ? 'ref-msg-assistant-body ref-msg-assistant-body--lazy' : 'ref-msg-assistant-body'}>
			{children}
		</div>
	);
}
