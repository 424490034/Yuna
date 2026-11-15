/**
 * 共享会话只读视图：连接状态、房间号、guest 列表、消息流与重连提示。
 */
import { useEffect, useMemo, useRef } from 'react';
import type { CollabGuestView } from '../../../types/collabTypes';
import { toMessageViews, type CollabStreamState } from './collabStreamModel';
import { CollabSharedMessage } from './CollabSharedMessage';
import type { CollabStreamConnection } from './useCollabGuestStream';

interface CollabSharedSessionViewProps {
	/** 流状态 */
	state: CollabStreamState;
	/** 连接状态 */
	connection: CollabStreamConnection;
	/** host 视角的 guest 列表 */
	guests: CollabGuestView[];
	/** 手动重连 */
	onReconnect: () => void;
}

/** 连接状态文案 */
function connectionLabel(connection: CollabStreamConnection): string {
	if (connection === 'connected') return '已连接';
	if (connection === 'connecting') return '连接中';
	if (connection === 'reconnecting') return '重连中';
	if (connection === 'error') return '连接异常';
	return '未连接';
}

/** 共享会话只读视图 */
export function CollabSharedSessionView({ state, connection, guests, onReconnect }: CollabSharedSessionViewProps) {
	const listRef = useRef<HTMLDivElement | null>(null);
	/** 消息列表 */
	const messages = useMemo(() => toMessageViews(state), [state]);

	// 消息增长时保持滚动到底部，避免手动回看被强制打断
	useEffect(() => {
		const node = listRef.current;
		if (!node) {
			return;
		}
		node.scrollTop = node.scrollHeight;
	}, [messages.length]);

	/** 是否正在连接 */
	const busy = connection === 'connecting' || connection === 'reconnecting';
	/** 是否展示空状态 */
	const empty = messages.length === 0;

	return (
		<div className="ref-settings-collab-stream-block">
			<div className="ref-settings-agent-card-row">
				<div>
					<div className="ref-settings-agent-card-title">共享内容</div>
					<p className="ref-settings-agent-card-desc">只读消息流，按快照与增量实时更新。</p>
				</div>
				<span className={`ref-settings-collab-badge ref-settings-collab-connection--${connection}`}>
					{connectionLabel(connection)}
				</span>
			</div>

			<div className="ref-settings-collab-status">
				<span>
					房间号：<strong>{state.roomId || '等待房间信息'}</strong>
				</span>
				<span className="ref-settings-collab-badge">{messages.length} 条消息</span>
				{state.resync ? <span className="ref-settings-collab-badge">正在重建快照</span> : null}
				<button type="button" className="ref-settings-remove-model" onClick={onReconnect} disabled={busy} aria-busy={busy}>
					{busy ? '重连中…' : '重新连接'}
				</button>
			</div>

			{guests.length > 0 ? (
				<div className="ref-settings-collab-guests">
					<span className="ref-settings-collab-guests-label">房间成员</span>
					{guests.map(guest => (
						<span key={guest.guestId} className="ref-settings-collab-badge">
							{guest.displayName}
						</span>
					))}
				</div>
			) : null}

			{state.error && !state.resync ? (
				<p className="ref-settings-collab-error">
					{state.error.message || '共享流出现异常，可尝试重新连接'}
				</p>
			) : null}
			{state.resync ? <p className="ref-settings-proxy-hint ref-settings-collab-notice">会话结构变化，正在按新快照重建。</p> : null}
			{state.endedReason ? (
				<p className="ref-settings-collab-error">共享已结束：{state.endedReason}</p>
			) : null}

			<div ref={listRef} className="ref-settings-collab-stream" aria-live="polite">
				{empty ? (
					<div className="ref-settings-collab-empty">
						<p className="ref-settings-collab-empty-title">还没有收到共享内容</p>
						<p className="ref-settings-collab-empty-desc">host 继续对话后，消息会实时出现在这里。</p>
					</div>
				) : (
					messages.map(message => <CollabSharedMessage key={message.key} message={message} />)
				)}
			</div>
		</div>
	);
}
