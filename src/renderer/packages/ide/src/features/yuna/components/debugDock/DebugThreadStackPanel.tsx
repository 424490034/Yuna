// info Dock 线程/栈帧/作用域视图：线程行 → 栈帧列表（点击选中）→ 作用域列表

import { useMemo } from 'react';
import type { DapScope, DapStackFrame } from '../../../../../../agent-chat/src/apis/dap';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { IdeDapSessionSnapshot } from '../../../../../../agent-chat/src/types/ipcTypes';
import { EmptyHint, List, ListRow, MutedText, RowText, SectionHeader, SectionTitle, StaticRow } from './debugDock.styles';
import { formatFrameLocation } from './debugDockUtils';

/** 线程/栈帧/作用域视图 props */
export interface DebugThreadStackPanelProps {
	/** 当前生效会话 */
	session: IdeDapSessionSnapshot | null;
	/** 栈帧列表 */
	frames: DapStackFrame[];
	/** 选中帧 id */
	frameId: number | null;
	/** 栈帧加载中 */
	stackLoading: boolean;
	/** 选择帧 */
	onSelectFrame: (frameId: number) => void;
	/** 作用域列表 */
	scopes: DapScope[];
	/** 作用域加载中 */
	inspectLoading: boolean;
}

/** 线程/栈帧/作用域视图 */
export function DebugThreadStackPanel(props: DebugThreadStackPanelProps) {
	const { session, frames, frameId, stackLoading, onSelectFrame, scopes, inspectLoading } = props;
	const { t } = useI18n();
	// info 预计算帧定位文本，避免渲染路径重复拼接
	const frameRows = useMemo(
		() => frames.map((frame) => ({ id: frame.id, name: frame.name, location: formatFrameLocation(frame) })),
		[frames],
	);
	// info 线程号（缺省展示占位）
	const threadLabel = session?.dapThreadId !== undefined ? String(session.dapThreadId) : '—';

	return (
		<>
			<SectionHeader>
				<SectionTitle>{t('agent.debug.threads')}</SectionTitle>
				{stackLoading ? <MutedText>{t('agent.debug.loading')}</MutedText> : null}
			</SectionHeader>
			<StaticRow>
				<RowText>{t('agent.debug.threadLabel', { id: threadLabel })}</RowText>
			</StaticRow>
			<SectionHeader>
				<SectionTitle>{t('agent.debug.stack')}</SectionTitle>
				<MutedText>{frameRows.length}</MutedText>
			</SectionHeader>
			{frameRows.length === 0 ? (
				<EmptyHint>{t('agent.debug.noFrames')}</EmptyHint>
			) : (
				<List>
					{frameRows.map((frame) => (
						<ListRow
							key={frame.id}
							type="button"
							$active={frame.id === frameId}
							onClick={() => onSelectFrame(frame.id)}
						>
							<RowText title={frame.name}>{frame.name}</RowText>
							<MutedText title={frame.location}>{frame.location}</MutedText>
						</ListRow>
					))}
				</List>
			)}
			<SectionHeader>
				<SectionTitle>{t('agent.debug.scopes')}</SectionTitle>
				{inspectLoading ? <MutedText>{t('agent.debug.loading')}</MutedText> : null}
			</SectionHeader>
			{scopes.length === 0 ? (
				<EmptyHint>{t('agent.debug.noScopes')}</EmptyHint>
			) : (
				<List>
					{scopes.map((scope) => (
						<StaticRow key={`${scope.name}-${scope.variablesReference}`}>
							<RowText>{scope.name}</RowText>
							<MutedText>#{scope.variablesReference}</MutedText>
						</StaticRow>
					))}
				</List>
			)}
		</>
	);
}
