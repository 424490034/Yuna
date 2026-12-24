/**
 * ReferenceScmGroup 测试：丢弃与暂存冲突确认文案的路由。
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { GitSyncSummary } from '../../../../../../../../agent-chat/src/hooks/useGitIntegration';
import { ReferenceScmGroup } from '../../../../../../../../agent-chat/src/components/sidebar/ReferenceScmGroup';
import type { ReferenceScmActions } from '../../../../../../../../agent-chat/src/components/sidebar/scm/scmGroupTypes';

// 文件图标桩：避免引入 react-dom/server
jest.mock('../../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: ({ fileName, isDirectory }: { fileName: string; isDirectory: boolean }) => (
		<span data-testid="file-icon">{isDirectory ? `dir:${fileName}` : `file:${fileName}`}</span>
	),
}));

// 提交输入桩：避开 Monaco 编辑器
jest.mock('../../../../../../../../agent-chat/src/components/sidebar/scm/ScmCommitInput', () => ({
	ScmCommitInput: (props: { branch: string }) => <textarea data-testid="commit-input" data-branch={props.branch} />,
}));

// 主题弹窗桩：只保留标题、正文与按钮文案
jest.mock('../../../../../../../../agent-chat/src/components/common/editorThemeModal.styles', () => {
	const react = jest.requireActual<typeof import('react')>('react');
	type ModalProps = {
		open: boolean;
		title: string;
		okText?: string;
		onOk: () => void;
		onCancel: () => void;
		children: React.ReactNode;
	};
	return {
		EditorThemeModal: ({ open, title, okText, onOk, onCancel, children }: ModalProps) =>
			open
				? react.createElement(
						'div',
						{ 'data-testid': 'confirm-modal' },
						react.createElement('h3', null, title),
						children,
						react.createElement('button', { type: 'button', onClick: onOk }, okText),
						react.createElement('button', { type: 'button', onClick: onCancel }, '取消'),
					)
				: null,
	};
});

/** 构造写操作集合 */
function makeActions(): ReferenceScmActions {
	const ok = jest.fn(async () => true);
	return {
		stageAll: ok,
		stageFile: ok,
		unstage: ok,
		stageFiles: jest.fn(async () => true),
		unstageFiles: ok,
		discardFile: jest.fn(async () => true),
		discardFolder: ok,
		commit: jest.fn(async () => true),
		unstageAll: ok,
		push: ok,
		sync: ok,
		pull: ok,
		fetch: ok,
		stash: ok,
		stashList: jest.fn(async () => null),
		stashPop: ok,
		stashDrop: jest.fn(),
		undoCommit: jest.fn(),
		pendingDanger: null,
		confirmDanger: jest.fn(async () => undefined),
		cancelDanger: jest.fn(),
		listBranches: jest.fn(async () => null),
		checkoutBranch: jest.fn(async () => true),
		checkoutRemoteBranch: jest.fn(async () => true),
		abort: jest.fn(async () => true),
	};
}

/** 渲染覆盖项（可选 shell 与打开 HEAD 回调） */
interface RenderOverrides {
	shell?: NonNullable<Window['yunaShell']>;
	onOpenFileHead?: (rel: string, rootKey: string) => void;
	sync?: GitSyncSummary;
}

/** 渲染参考项目组 */
function renderGroup(
	paths: string[],
	pathStatus: Record<string, { xy: string; label: string }>,
	actions: ReferenceScmActions,
	overrides: RenderOverrides = {},
) {
	return render(
		<I18nProvider>
			<ReferenceScmGroup
				folder={{ rootKey: 'ref1', absPath: 'D:/ref', name: 'ref', kind: 'reference' }}
				shell={overrides.shell}
				paths={paths}
				pathStatus={pathStatus}
				isRepo
				busy={false}
				actions={actions}
				onOpenFile={jest.fn()}
				onOpenChange={jest.fn()}
				onOpenMergeEditor={jest.fn()}
				copyPath={jest.fn()}
				reveal={jest.fn()}
				revealInOs={jest.fn()}
				onOpenFileHead={overrides.onOpenFileHead}
				sync={overrides.sync}
				viewMode="tree"
				sortKey="path"
			/>
		</I18nProvider>,
	);
}

describe('ReferenceScmGroup 确认文案', () => {
	it('未跟踪文件丢弃使用删除文案并执行丢弃', () => {
		const actions = makeActions();
		const { container } = renderGroup(['new.ts'], { 'new.ts': { xy: '??', label: 'U' } }, actions);

		const row = container.querySelector('[data-rel="new.ts"]') as HTMLElement;
		fireEvent.contextMenu(row);
		fireEvent.click(screen.getByRole('menuitem', { name: /放弃更改/ }));

		expect(screen.getByTestId('confirm-modal')).toHaveTextContent('确定要删除未跟踪文件 "new.ts" 吗？');
		expect(screen.getByTestId('confirm-modal')).toHaveTextContent('可从回收站还原该文件。');
		fireEvent.click(screen.getByRole('button', { name: '删除文件' }));

		expect(actions.discardFile).toHaveBeenCalledWith('ref1', 'new.ts');
	});

	it('暂存冲突文件先确认再执行暂存', () => {
		const actions = makeActions();
		const { container } = renderGroup(['conflict.ts'], { 'conflict.ts': { xy: 'UU', label: 'U' } }, actions);

		fireEvent.click(container.querySelector('[data-group="merge"] [data-icon="add"]') as HTMLElement);

		expect(screen.getByTestId('confirm-modal')).toHaveTextContent('确定要暂存 1 个存在合并冲突的文件吗？');
		fireEvent.click(screen.getByRole('button', { name: '确认' }));

		expect(actions.stageFiles).toHaveBeenCalledWith('ref1', ['conflict.ts']);
	});

	it('行菜单打开 HEAD 与工作区比较按该根转发', async () => {
		const actions = makeActions();
		const onOpenFileHead = jest.fn();
		const invoke = jest.fn(async () => ({ ok: true, diff: '+next' }));
		const { container } = renderGroup(['a.ts'], { 'a.ts': { xy: ' M', label: 'M' } }, actions, {
			shell: { invoke } as unknown as NonNullable<Window['yunaShell']>,
			onOpenFileHead,
		});

		fireEvent.contextMenu(container.querySelector('[data-rel="a.ts"]') as HTMLElement);
		fireEvent.click(screen.getByRole('menuitem', { name: '打开文件（HEAD）' }));
		expect(onOpenFileHead).toHaveBeenCalledWith('a.ts', 'ref1');

		fireEvent.contextMenu(container.querySelector('[data-rel="a.ts"]') as HTMLElement);
		fireEvent.click(screen.getByRole('menuitem', { name: '与工作区比较' }));

		expect(invoke).toHaveBeenCalledWith('git:diffWorktree', { rel: 'a.ts' }, 'ref1');
		expect(await screen.findByText('+next')).toBeInTheDocument();
	});
});

describe('ReferenceScmGroup 主动作文案', () => {
	it('同步更改按钮文案与提示包含落后/领先计数', () => {
		const actions = makeActions();
		const { container } = renderGroup([], {}, actions, {
			sync: { hasUpstream: true, ahead: 2, behind: 1, branch: 'main' },
		});
		const row = container.querySelector('.ref-scmv-action-row') as HTMLElement;
		const button = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(row).toHaveAttribute('data-primary-kind', 'sync');
		expect(button).toHaveAttribute('title', '同步更改 1↓ 2↑');
		expect(button).toHaveAttribute('aria-label', '同步更改 1↓ 2↑');
	});

	it('发布分支按钮文案保持简短，提示包含分支名', () => {
		const actions = makeActions();
		const { container } = renderGroup([], {}, actions, {
			sync: { hasUpstream: false, ahead: 0, behind: 0, branch: 'feat/x' },
		});
		const button = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(button).toHaveAttribute('title', '发布分支 "feat/x"');
	});

	it('创建分支事件仅展开该根分支列表', () => {
		const actions = makeActions();
		renderGroup(['a.ts'], { 'a.ts': { xy: ' M', label: 'M' } }, actions);

		expect(document.querySelector('.ref-quick-open-panel')).toBeNull();
		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-create-branch', { detail: { rootKey: 'ref1' } }));
		});

		expect(document.querySelector('.ref-quick-open-panel')).not.toBeNull();
	});
});

describe('ReferenceScmGroup 储藏消息', () => {
	it('更多菜单储藏打开消息弹窗并按输入消息执行储藏', async () => {
		const actions = makeActions();
		const { container } = renderGroup(['a.ts'], { 'a.ts': { xy: ' M', label: 'M' } }, actions);

		fireEvent.click(container.querySelector('.ref-scmv-repo-more') as HTMLElement);
		fireEvent.click(screen.getByRole('menuitem', { name: '暂存到储藏' }));

		expect(screen.getByText('储藏更改')).toBeInTheDocument();
		fireEvent.change(screen.getByPlaceholderText('储藏信息（可选）'), {
			target: { value: ' wip ref ' },
		});

		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '储藏' }));
		});

		expect(actions.stash).toHaveBeenCalledWith('ref1', 'wip ref');
	});

	it('标题栏储藏事件按根标识打开消息弹窗', () => {
		const actions = makeActions();
		renderGroup(['a.ts'], { 'a.ts': { xy: ' M', label: 'M' } }, actions);

		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-stash', { detail: { rootKey: 'ref1' } }));
		});

		expect(screen.getByText('储藏更改')).toBeInTheDocument();
		expect(actions.stash).not.toHaveBeenCalled();
	});
});
