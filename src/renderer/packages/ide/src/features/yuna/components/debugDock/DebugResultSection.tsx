// info Dock「最近一次调试结果」区：复用 debugCard 的事件解析与分组渲染，只读消费不改动其文件

import { useMemo } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { DebugResultSnapshot } from '../../../../../../agent-chat/src/utils/debugStateStore';
import { DebugSectionRenderer } from '../../../../../../agent-chat/src/components/panel/debugCard/DebugSectionRenderer';
import { extractDebugViewFromEvent } from '../../../../../../agent-chat/src/components/panel/debugCard/utils';
import { EmptyHint, ResultBox, SectionHeader, SectionTitle } from './debugDock.styles';

/** 最近一次调试结果区 props */
export interface DebugResultSectionProps {
	/** 最近一次调试结果快照 */
	record: DebugResultSnapshot | null;
}

/** 最近一次调试结果区 */
export function DebugResultSection({ record }: DebugResultSectionProps) {
	const { t } = useI18n();
	// info 解析为 debugCard 块（非法形态返回 null）
	const block = useMemo(() => {
		if (!record) return null;
		return extractDebugViewFromEvent(
			{ type: 'ide_debug_result', threadId: record.threadId, action: record.action, view: record.view },
			`dock-${record.at}`,
		);
	}, [record]);

	return (
		<>
			<SectionHeader>
				<SectionTitle>{t('agent.debug.lastResult')}</SectionTitle>
			</SectionHeader>
			{block ? (
				<ResultBox>
					<DebugSectionRenderer block={block} />
				</ResultBox>
			) : (
				<EmptyHint>{t('agent.debug.noResult')}</EmptyHint>
			)}
		</>
	);
}
