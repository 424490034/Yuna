/**
 * 侧栏容器视图切换冒烟 — 五个分区各渲染一次、标题不重复。
 */

import { useMemo, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellChromeCore: () => ({ t: (key: string) => key }),
	useAppShellGitActions: () => ({ refreshGit: jest.fn(), refreshReferenceStatus: jest.fn() }),
	useAppShellGitMeta: () => ({
		gitLines: [],
		gitStatusOk: true,
		diffLoading: false,
		gitBranch: 'main',
		gitBranchList: [],
		gitBranchListCurrent: 'main',
		treeEpoch: 0,
	}),
	useAppShellGitFiles: () => ({
		gitPathStatus: {},
		gitChangedPaths: [],
		diffPreviews: {},
		loadGitDiffPreviews: jest.fn(),
		referenceChangedPaths: {},
		referenceIsRepo: {},
		referencePathStatus: {},
		referenceSyncStatus: {},
		gitStagedRels: [],
		gitUnstagedRels: [],
		gitUntrackedRels: [],
		gitConflictRels: [],
	}),
	useAppShellWorkspace: () => ({ workspace: 'D:/ws' }),
}));

jest.mock('../../../../../../../agent-chat/src/i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

jest.mock('../../../../../../../agent-chat/src/hooks/useWorkspaceProblems', () => ({
	useWorkspaceProblems: () => ({ problems: [], counts: { error: 0, warning: 0, info: 0, total: 0 } }),
}));

jest.mock('../../../../../../../agent-chat/src/explorer/ExplorerTree', () => {
	const { forwardRef } = jest.requireActual<typeof import('react')>('react');
	return {
		ExplorerTree: forwardRef(function MockExplorerTree() {
			return <div data-testid="mock-explorer-tree" />;
		}),
	};
});

jest.mock('../../../../../../../agent-chat/src/explorer/components/ExplorerRecoveryDialogs', () => ({
	ExplorerUndoConfirmDialog: () => null,
}));

jest.mock('../../../../../../../agent-chat/src/components/sidebar/EditorOpenEditorsSection', () => ({
	EditorOpenEditorsSection: () => <div data-testid="mock-open-editors" />,
}));

jest.mock('../../../../../../../agent-chat/src/components/sidebar/SearchPanel', () => ({
	SearchPanel: () => <div data-testid="mock-search-panel" />,
}));

jest.mock('../../../../../../../agent-chat/src/components/sidebar/ScmMainGroup', () => ({
	ScmMainGroup: () => <div data-testid="mock-scm-main" />,
}));

// info 源代码管理分区按真实组件挂载依赖大量 Git 上下文；冒烟测试只验证视图切换，用桩替代分区本体
jest.mock('../../../../../../../agent-chat/src/components/sidebar/EditorScmSidebarSection', () => ({
	EditorLeftSidebarGitPane: () => (
		<div data-testid="mock-scm-main">
			<span className="ref-editor-sidebar-section-name">app.tabGit</span>
		</div>
	),
}));

jest.mock('../../../../../../../agent-chat/src/components/sidebar/ReferenceScmGroup', () => ({
	ReferenceScmGroup: () => <div data-testid="mock-reference-scm" />,
}));

jest.mock('../ScmGraphView', () => ({
	ScmGraphView: () => <div data-testid="mock-scm-graph" />,
}));

jest.mock('../../../../../../../agent-chat/src/components/sidebar/GitOutputPanel', () => ({ GitOutputPanel: () => null }));

jest.mock('../../../../../../../agent-chat/src/components/extensions/ExtensionsPane', () => ({
	ExtensionsPane: () => <div data-testid="mock-extensions-pane" />,
}));

import { EditorLeftSidebar } from '../../../../../../../agent-chat/src/components/sidebar/EditorLeftSidebar';
import { buildEditorLeftSidebarProps } from './helpers/editorLeftSidebarSmokeFixture';

/** 统计文本出现次数 */
function countOccurrences(text: string | null, needle: string): number {
	return text ? text.split(needle).length - 1 : 0;
}

/** 侧栏渲染宿主（维护当前视图状态，模拟真实切换） */
function Harness() {
	const [view, setView] = useState<'explorer' | 'search' | 'git' | 'extensions' | 'problems'>('explorer');
	const props = useMemo(() => buildEditorLeftSidebarProps({ view, setView, withShell: true }), [view]);
	return <EditorLeftSidebar {...props} />;
}

describe('EditorLeftSidebar 视图切换冒烟', () => {
	it('五个分区各渲染一次，活动分区标题不重复', () => {
		const { container } = render(<Harness />);
		/** 当前可见分区插槽 */
		const activeSlot = () => container.querySelector<HTMLElement>('.ref-editor-pane-slot:not(.is-hidden)');

		// 资源管理器（默认视图）
		expect(activeSlot()?.querySelector('[data-testid="mock-explorer-tree"]')).toBeTruthy();
		expect(countOccurrences(activeSlot()?.textContent ?? '', 'app.tabExplorer')).toBe(1);

		// 搜索
		fireEvent.click(screen.getByRole('button', { name: 'app.tabSearch' }));
		expect(activeSlot()?.querySelector('[data-testid="mock-search-panel"]')).toBeTruthy();
		expect(countOccurrences(activeSlot()?.textContent ?? '', 'app.tabSearch')).toBe(1);

		// 源代码管理
		fireEvent.click(screen.getByRole('button', { name: 'app.tabGit' }));
		expect(activeSlot()?.querySelector('[data-testid="mock-scm-main"]')).toBeTruthy();
		expect(countOccurrences(activeSlot()?.textContent ?? '', 'app.tabGit')).toBe(1);

		// 扩展
		fireEvent.click(screen.getByRole('button', { name: 'extensions.title' }));
		expect(activeSlot()?.querySelector('[data-testid="mock-extensions-pane"]')).toBeTruthy();

		// 问题
		fireEvent.click(screen.getByRole('button', { name: 'app.tabProblems' }));
		expect(activeSlot()?.querySelector('.ref-editor-sidebar-empty')).toBeTruthy();

		// 切换后仅一个分区可见，且三个带标题的分区标题各出现一次
		expect(container.querySelectorAll('.ref-editor-pane-slot:not(.is-hidden)')).toHaveLength(1);
		expect(screen.getAllByText('app.tabExplorer')).toHaveLength(1);
		expect(screen.getAllByText('app.tabSearch')).toHaveLength(1);
		expect(screen.getAllByText('app.tabGit')).toHaveLength(1);
	});
});
