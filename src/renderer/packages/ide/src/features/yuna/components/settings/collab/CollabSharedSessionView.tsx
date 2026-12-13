/**
 * 共享会话只读视图：连接状态、房间号、guest 列表、消息流与重连提示。
 */
import { useEffect, useMemo, useRef } from 'react';
import { useI18n, type TFunction } from '../../../i18n';
import type { CollabGuestView, CollabInputKind } from '../../../types/collabTypes';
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
function connectionLabel(connection: CollabStreamConnection, t: TFunction): string {
	if (connection === 'connected') return t('settings.collab.connection.connected');
	if (connection === 'connecting') return t('settings.collab.connection.connecting');
	if (connection === 'reconnecting') return t('settings.collab.connection.reconnecting');
	if (connection === 'error') return t('settings.collab.connection.error');
	return t('settings.collab.connection.idle');
}

/** 等待输入类型文案 */
function waitingKindLabel(kind: CollabInputKind | null, t: TFunction): string {
	if (kind === 'approval') return t('settings.collab.stream.waitingKind.approval');
	if (kind === 'ask') return t('settings.collab.stream.waitingKind.ask');
	return t('settings.collab.stream.waitingKind.dialog');
}

/** 共享会话只读视图 */
export function CollabSharedSessionView({ state, connection, guests, onReconnect }: CollabSharedSessionViewProps) {
	const { t } = useI18n();
	const listRef = useRef<HTMLDivElement | null>(null);
	/** 消息列表 */
	const messages = useMemo(() => toMessageViews(state, t), [state, t]);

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
					<div className="ref-settings-agent-card-title">
						{t('settings.collab.stream.title')}
					</div>
					<p className="ref-settings-agent-card-desc">
						{t('settings.collab.stream.desc')}
					</p>
				</div>
				<span className={`ref-settings-collab-badge ref-settings-collab-connection--${connection}`}>
					{connectionLabel(connection, t)}
				</span>
			</div>

			<div className="ref-settings-collab-status">
				<span>
					{t('settings.collab.stream.roomLabel')}
					<strong>
						{state.roomId || t('settings.collab.stream.waitingRoom')}
					</strong>
				</span>
				<span className="ref-settings-collab-badge">
					{t('settings.collab.stream.messageCount', { count: messages.length })}
				</span>
				{state.resync ? (
					<span className="ref-settings-collab-badge">
						{t('settings.collab.stream.rebuilding')}
					</span>
				) : null}
				<button type="button" className="ref-settings-remove-model" onClick={onReconnect} disabled={busy} aria-busy={busy}>
					{busy
						? t('settings.collab.stream.reconnecting')
						: t('settings.collab.stream.reconnect')}
				</button>
			</div>

			{guests.length > 0 ? (
				<div className="ref-settings-collab-guests">
					<span className="ref-settings-collab-guests-label">
						{t('settings.collab.stream.members')}
					</span>
					{guests.map(guest => (
						<span key={guest.guestId} className="ref-settings-collab-badge">
							{guest.displayName}
						</span>
					))}
				</div>
			) : null}

			{state.inputRequired ? (
				<p className="ref-settings-proxy-hint ref-settings-collab-notice">
					{t('settings.collab.stream.waitingInput', { kind: waitingKindLabel(state.inputKind, t) })}
					{state.waitingTitle ? ` · ${state.waitingTitle}` : ''}
				</p>
			) : null}
			{state.error && (!state.resync || state.error.code === 'digest-mismatch') ? (
				<p className="ref-settings-collab-error">
					{state.error.message || t('settings.collab.stream.errorFallback')}
				</p>
			) : null}
			{state.resync ? (
				<p className="ref-settings-proxy-hint ref-settings-collab-notice">
					{t('settings.collab.stream.resyncNotice')}
				</p>
			) : null}
			{state.endedReason ? (
				<p className="ref-settings-collab-error">
					{t('settings.collab.stream.ended', { reason: state.endedReason })}
				</p>
			) : null}

			<div ref={listRef} className="ref-settings-collab-stream" aria-live="polite">
				{empty ? (
					<div className="ref-settings-collab-empty">
						<p className="ref-settings-collab-empty-title">
							{t('settings.collab.stream.emptyTitle')}
						</p>
						<p className="ref-settings-collab-empty-desc">
							{t('settings.collab.stream.emptyDesc')}
						</p>
					</div>
				) : (
					messages.map(message => <CollabSharedMessage key={message.key} message={message} />)
				)}
			</div>
		</div>
	);
}
