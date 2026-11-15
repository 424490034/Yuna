/**
 * SCM 文件历史分节 — 行右键「查看文件历史」打开的单文件时间线。
 *
 * 复用 ScmSectionShell 外壳与 Graph 视图类样式；目标为 null 时整节不渲染。
 */

import { useState } from 'react';
import { useI18n } from '../../../../i18n';
import { ScmTimelineView } from './ScmTimelineView';
import { ScmSectionShell } from '../views/ScmSectionShell';
import type { TimelineShell } from './types';

/** 分节属性 */
export interface ScmTimelineSectionProps {
	/** shell 调用入口 */
	shell: TimelineShell | undefined;
	/** 时间线目标（null = 分节关闭不渲染） */
	target: { rootKey: string; rel: string } | null;
	/** 打开提交级多文件差异（缺省时不绑定） */
	onOpenCommitDiff?(hash: string, rootKey: string): void;
	/** 错误提示 */
	onActionError(message: string): void;
}

/** SCM 文件历史分节 */
export function ScmTimelineSection({ shell, target, onOpenCommitDiff, onActionError }: ScmTimelineSectionProps) {
	const { t } = useI18n();
	// 分节展开态（重新打开目标时恢复展开由 key 重建保证）
	const [expanded, setExpanded] = useState(true);

	// 目标为空：分节整体不渲染
	if (!target) {
		return null;
	}

	return (
		<ScmSectionShell
			title={`${t('scm.title.fileHistory')} · ${target.rel}`}
			expanded={expanded}
			onToggle={() => setExpanded((value) => !value)}
			bodyClassName="ref-scmv-section-body--timeline"
		>
			<ScmTimelineView
				key={`${target.rootKey}:${target.rel}`}
				shell={shell}
				rootKey={target.rootKey}
				rel={target.rel}
				onClose={() => setExpanded(false)}
				onOpenCommitDiff={(hash, rootKey) => onOpenCommitDiff?.(hash, rootKey)}
				onError={onActionError}
			/>
		</ScmSectionShell>
	);
}
