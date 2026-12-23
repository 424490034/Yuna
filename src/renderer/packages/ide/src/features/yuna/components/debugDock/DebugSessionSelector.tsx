// info Dock 会话选择器：按线程过滤会话，展示 adapter/program/state 徽标；无会话时展示空态

import { useMemo } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { IdeDapSessionSnapshot } from '../../../../../../agent-chat/src/types/ipcTypes';
import { Badge, EmptyHint, List, ListRow, MutedText, RowText, SectionHeader, SectionTitle } from './debugDock.styles';

/** 会话选择器 props */
export interface DebugSessionSelectorProps {
	/** 当前线程会话列表 */
	sessions: IdeDapSessionSnapshot[];
	/** 生效会话 id */
	selectedSessionId: string | null;
	/** 选择会话 */
	onSelect: (sessionId: string) => void;
}

/** 会话状态对应的徽标色调 */
function stateTone(state: IdeDapSessionSnapshot['state']): 'primary' | 'muted' | 'error' {
	if (state === 'stopped' || state === 'running') return 'primary';
	if (state === 'terminated') return 'error';
	return 'muted';
}

/** 取文件名（路径末段） */
function baseName(path: string): string {
	const segments = path.split(/[\\/]/);
	return segments[segments.length - 1] || path;
}

/** 会话选择器 */
export function DebugSessionSelector({ sessions, selectedSessionId, onSelect }: DebugSessionSelectorProps) {
	const { t } = useI18n();
	// info 会话标题列表（避免渲染路径重复计算）
	const items = useMemo(
		() =>
			sessions.map((session) => ({
				id: session.id,
				adapter: session.adapter,
				program: baseName(session.program),
				state: session.state,
				tone: stateTone(session.state),
			})),
		[sessions],
	);

	return (
		<>
			<SectionHeader>
				<SectionTitle>{t('agent.debug.sessions')}</SectionTitle>
				<MutedText>{items.length}</MutedText>
			</SectionHeader>
			{items.length === 0 ? (
				<EmptyHint>{t('agent.debug.noSession')}</EmptyHint>
			) : (
				<List>
					{items.map((item) => (
						<ListRow
							key={item.id}
							type="button"
							$active={item.id === selectedSessionId}
							onClick={() => onSelect(item.id)}
						>
							<Badge $tone="muted">{item.adapter}</Badge>
							<RowText title={item.program}>{item.program}</RowText>
							<Badge $tone={item.tone}>{item.state}</Badge>
						</ListRow>
					))}
				</List>
			)}
		</>
	);
}
