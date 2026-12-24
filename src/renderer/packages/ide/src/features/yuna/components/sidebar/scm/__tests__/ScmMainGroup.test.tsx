/**
 * ScmMainGroup 测试：主动作同步计数、发布分支提示与无暂存提交可用性。
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { GitPathStatusMap } from '../../../../../../../../agent-chat/src/explorer/types';
import type { ScmWriteActions } from '../../../../../../../../agent-chat/src/hooks/useScmWriteActions';
import { ScmMainGroup } from '../../../../../../../../agent-chat/src/components/sidebar/ScmMainGroup';
import type { ScmMainGroupProps } from '../../../../../../../../agent-chat/src/components/sidebar/scm/scmGroupTypes';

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

/** 构造主项目写操作桩 */
function makeActions(): ScmWriteActions {
	return {
		busy: false,
		commit: jest.fn(async () => true),
		commitOptions: jest.fn(async () => ({ canAmend: true })),
		push: jest.fn(async () => true),
		sync: jest.fn(async () => true),
		abort: jest.fn(async () => true),
		stash: jest.fn(async () => true),
		stashList: jest.fn(async () => null),
	} as unknown as ScmWriteActions;
}

/** 构造主项目组属性 */
function makeProps(overrides: Partial<ScmMainGroupProps> = {}): ScmMainGroupProps {
	return {
		repoName: 'yuna',
		shell: undefined,
		branch: 'main',
		staged: [],
		unstaged: [],
		untracked: [],
		conflicts: [],
		pathStatus: {} as GitPathStatusMap,
		branchList: [],
		branchListCurrent: 'main',
		onCheckoutBranch: jest.fn(),
		actions: makeActions(),
		onRefresh: jest.fn(),
		onOpenFile: jest.fn(),
		onOpenChange: jest.fn(),
		onOpenMergeEditor: jest.fn(),
		copyPath: jest.fn(),
		reveal: jest.fn(),
		revealInOs: jest.fn(),
		viewMode: 'tree',
		sortKey: 'path',
		...overrides,
	};
}

/** 构造分离头指针仓库状态通道桩 */
function makeDetachedShell(): NonNullable<Window['yunaShell']> {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:repoState') {
			return {
				ok: true,
				state: 'none',
				isDetached: true,
				hasHead: true,
				upstream: 'origin/main',
				ahead: 2,
				behind: 1,
				rebaseCommitMessage: '',
			};
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染主项目组 */
function renderGroup(props: ScmMainGroupProps) {
	return render(
		<I18nProvider>
			<ScmMainGroup {...props} />
		</I18nProvider>,
	);
}

describe('ScmMainGroup 主动作', () => {
	it('同步更改按钮文案与提示包含落后/领先计数', () => {
		const { container } = renderGroup(
			makeProps({ sync: { hasUpstream: true, ahead: 2, behind: 1, branch: 'main' } }),
		);
		const row = container.querySelector('.ref-scmv-action-row') as HTMLElement;
		const button = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(row).toHaveAttribute('data-primary-kind', 'sync');
		expect(button).toHaveAttribute('title', '同步更改 1↓ 2↑');
		expect(button).toHaveAttribute('aria-label', '同步更改 1↓ 2↑');
	});

	it('发布分支提示包含分支名且文案保持简短', () => {
		const { container } = renderGroup(
			makeProps({ branch: 'feat/x', sync: { hasUpstream: false, ahead: 0, behind: 0, branch: 'feat/x' } }),
		);
		const button = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(button).toHaveAttribute('title', '发布分支 "feat/x"');
	});

	it('仅有未暂存变更时提交按钮可用', () => {
		const { container } = renderGroup(
			makeProps({
				unstaged: ['a.ts'],
				pathStatus: { 'a.ts': { xy: ' M', label: 'M' } } as GitPathStatusMap,
				sync: { hasUpstream: true, ahead: 0, behind: 0, branch: 'main' },
			}),
		);
		const row = container.querySelector('.ref-scmv-action-row') as HTMLElement;
		const button = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(row).toHaveAttribute('data-primary-kind', 'commit');
		expect(button).not.toBeDisabled();
	});

	it('标题栏储藏事件打开消息弹窗并按输入消息执行储藏', async () => {
		const actions = makeActions();
		renderGroup(makeProps({ actions }));

		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-stash', { detail: { rootKey: 'main' } }));
		});

		expect(screen.getByText('储藏更改')).toBeInTheDocument();
		fireEvent.change(screen.getByPlaceholderText('储藏信息（可选）'), {
			target: { value: '  wip  ' },
		});

		await act(async () => {
			fireEvent.click(screen.getByRole('button', { name: '储藏' }));
		});

		expect(actions.stash).toHaveBeenCalledWith('wip');
	});

	it('取消储藏消息弹窗不执行储藏', () => {
		const actions = makeActions();
		renderGroup(makeProps({ actions }));

		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-stash', { detail: { rootKey: 'main' } }));
		});
		fireEvent.click(screen.getByRole('button', { name: '取消' }));

		expect(actions.stash).not.toHaveBeenCalled();
	});
});

describe('ScmMainGroup 分离头指针', () => {
	it('有变更时固定展示可用提交且不展示发布/同步', async () => {
		const { container } = renderGroup(
			makeProps({
				shell: makeDetachedShell(),
				branch: '',
				unstaged: ['a.ts'],
				pathStatus: { 'a.ts': { xy: ' M', label: 'M' } } as GitPathStatusMap,
				sync: { hasUpstream: true, ahead: 2, behind: 1, branch: 'main' },
			}),
		);

		await waitFor(() => {
			expect(container.querySelector('.ref-scmv-action-row')).toHaveAttribute('data-primary-kind', 'commitDetached');
		});
		const button = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(button).toHaveAttribute('title', '提交');
		expect(button).not.toBeDisabled();
		expect(button.getAttribute('title')).not.toContain('发布分支');
		expect(button.getAttribute('title')).not.toContain('同步更改');
		expect(container.querySelector('.ref-scmv-action-more')).toBeNull();
	});

	it('无变更时提交按钮禁用且不展示发布/同步', async () => {
		const { container } = renderGroup(
			makeProps({
				shell: makeDetachedShell(),
				branch: '',
				sync: { hasUpstream: true, ahead: 2, behind: 1, branch: 'main' },
			}),
		);

		await waitFor(() => {
			expect(container.querySelector('.ref-scmv-action-row')).toHaveAttribute('data-primary-kind', 'commitDetached');
		});
		const button = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(button).toHaveAttribute('title', '提交');
		expect(button).toBeDisabled();
		expect(button.getAttribute('title')).not.toContain('发布分支');
		expect(button.getAttribute('title')).not.toContain('同步更改');
	});
});
