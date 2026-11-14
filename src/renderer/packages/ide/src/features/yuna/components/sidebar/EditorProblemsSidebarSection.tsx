import { memo } from 'react';
import { useI18n } from '../../i18n';
import { useWorkspaceProblems } from '../../hooks/useWorkspaceProblems';
import { EditorLeftSidebarProblemsPane } from './EditorLeftSidebarProblemsPane';
import type { YunaFolder } from '../../utils/workspaceFolders';

/** 问题分节 props */
export interface EditorProblemsSidebarSectionProps {
	/** 多根 folder 列表（问题归属聚合） */
	folders: YunaFolder[];
	/** 工作区路径（问题归属聚合；未打开工作区为 null） */
	workspace: string | null;
	/** 点击问题行跳转编辑器 */
	onOpenMatchAtLine: (
		rel: string,
		rootKey: string,
		line: number,
		selection?: { startColumn: number; endColumn: number },
	) => void;
}

/** 问题分节：订阅 Monaco markers 并按工作区归属聚合（错误优先） */
export const EditorProblemsSidebarSection = memo(function EditorProblemsSidebarSection({
	folders,
	workspace,
	onOpenMatchAtLine,
}: EditorProblemsSidebarSectionProps) {
	const { t } = useI18n();
	// info 问题面板数据流：订阅 Monaco markers 并按工作区归属聚合（错误优先）
	const problemsState = useWorkspaceProblems(folders, workspace);
	return (
		<EditorLeftSidebarProblemsPane
			problems={problemsState.problems}
			counts={problemsState.counts}
			t={t}
			onOpen={onOpenMatchAtLine}
		/>
	);
});
