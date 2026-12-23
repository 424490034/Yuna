/**
 * 共享会话只读消息行：按角色展示文本、代码块与二进制占位元数据。
 */
import { useMemo } from 'react';
import type { CollabMessageView } from './collabStreamModel';

interface CollabSharedMessageProps {
	/** 消息视图 */
	message: CollabMessageView;
}

/** 格式化时间 */
function formatTime(timestamp: number | undefined): string {
	if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
		return '';
	}
	try {
		return new Date(timestamp).toLocaleTimeString();
	} catch {
		return '';
	}
}

/** 只读消息行 */
export function CollabSharedMessage({ message }: CollabSharedMessageProps) {
	/** 时间文案 */
	const timeText = useMemo(() => formatTime(message.timestamp), [message.timestamp]);

	return (
		<article className={`ref-settings-collab-message ref-settings-collab-message--${message.role}`}>
			<header className="ref-settings-collab-message-head">
				<span className="ref-settings-collab-message-role">{message.roleLabel}</span>
				{timeText ? <span className="ref-settings-collab-message-time">{timeText}</span> : null}
			</header>
			<div className="ref-settings-collab-message-body">
				{message.segments.map((segment, index) => {
					if (segment.type === 'text') {
						return (
							<p key={`${message.key}-text-${index}`} className="ref-settings-collab-message-text">
								{segment.text}
							</p>
						);
					}
					if (segment.type === 'code') {
						return (
							<pre key={`${message.key}-code-${index}`} className="ref-settings-collab-code">
								<code data-language={segment.language}>{segment.code}</code>
							</pre>
						);
					}
					return (
						<p key={`${message.key}-meta-${index}`} className="ref-settings-collab-message-meta">
							<span>{segment.label}</span>
							{segment.detail ? <span>{segment.detail}</span> : null}
						</p>
					);
				})}
			</div>
		</article>
	);
}
