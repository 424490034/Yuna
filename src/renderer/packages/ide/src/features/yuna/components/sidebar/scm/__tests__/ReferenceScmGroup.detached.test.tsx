/**
 * ReferenceScmGroup 分离头指针测试：主按钮固定为提交并抑制发布/同步。
 */

import { render, waitFor } from '@testing-library/react';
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

/** 渲染分离头指针参考项目组 */
function renderDetached(paths: string[], pathStatus: Record<string, { xy: string; label: string }>) {
	const actions = makeActions();
	const sync: GitSyncSummary = { hasUpstream: true, ahead: 2, behind: 1, branch: 'main' };
	return render(
		<I18nProvider>
			<ReferenceScmGroup
				folder={{ rootKey: 'ref1', absPath: 'D:/ref', name: 'ref', kind: 'reference' }}
				shell={makeDetachedShell()}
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
				sync={sync}
				viewMode="tree"
				sortKey="path"
			/>
		</I18nProvider>,
	);
}

describe('ReferenceScmGroup 分离头指针', () => {
	it('有变更时固定展示可用提交且不展示发布/同步', async () => {
		const { container } = renderDetached(['a.ts'], { 'a.ts': { xy: ' M', label: 'M' } });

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
		const { container } = renderDetached([], {});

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
