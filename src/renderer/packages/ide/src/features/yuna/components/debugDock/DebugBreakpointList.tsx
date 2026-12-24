// info Dock 断点列表：按文件分组展示行号、verified 状态与适配器说明

import { useMemo } from 'react';
import type { DapBreakpointItem } from '../../../../../../agent-chat/src/apis/dap';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import {
	Badge,
	BreakpointFileHeader,
	EmptyHint,
	List,
	MutedText,
	SectionHeader,
	SectionTitle,
	StaticRow,
} from './debugDock.styles';
import { groupBreakpointsByFile } from './debugDockUtils';

/** 断点列表 props */
export interface DebugBreakpointListProps {
	/** 断点条目 */
	items: DapBreakpointItem[];
	/** 是否加载中 */
	loading: boolean;
}

/** 取文件名（路径末段） */
function baseName(path: string): string {
	const segments = path.split(/[\\/]/);
	return segments[segments.length - 1] || path;
}

/** 断点列表 */
export function DebugBreakpointList({ items, loading }: DebugBreakpointListProps) {
	const { t } = useI18n();
	// info 按文件分组（保持出现顺序）
	const groups = useMemo(() => groupBreakpointsByFile(items), [items]);

	return (
		<>
			<SectionHeader>
				<SectionTitle>{t('agent.debug.breakpoint')}</SectionTitle>
				{loading ? <MutedText>{t('agent.debug.loading')}</MutedText> : <MutedText>{items.length}</MutedText>}
			</SectionHeader>
			{groups.length === 0 ? (
				<EmptyHint>{t('agent.debug.noBreakpoints')}</EmptyHint>
			) : (
				<List>
					{groups.map((group) => (
						<div key={group.file}>
							<BreakpointFileHeader title={group.file}>
								{baseName(group.file)} ({group.items.length})
							</BreakpointFileHeader>
							{group.items.map((item) => (
								<StaticRow key={`${item.file}:${item.line}:${item.condition ?? ''}`}>
									<MutedText>{t('agent.debug.line')}</MutedText>
									<MutedText>{item.line}</MutedText>
									<MutedText title={item.message ?? ''}>{item.condition ?? ''}</MutedText>
									<Badge $tone={item.verified === true ? 'primary' : 'muted'}>
										{item.verified === true ? t('agent.debug.verified') : t('agent.debug.pending')}
									</Badge>
									{item.message ? <MutedText>{item.message}</MutedText> : null}
								</StaticRow>
							))}
						</div>
					))}
				</List>
			)}
		</>
	);
}
