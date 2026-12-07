// 助手消息正文外壳：统一 ref-msg-assistant-body 类，主/侧类名唯一出口
import type { ReactNode } from 'react';

export interface AssistantMessageBodyProps {
	children: ReactNode;
}

/** 助手消息正文外壳：主/侧共用的类名唯一出口，内层内容由调用方组装 */
export function AssistantMessageBody({ children }: AssistantMessageBodyProps) {
	return <div className="ref-msg-assistant-body">{children}</div>;
}
