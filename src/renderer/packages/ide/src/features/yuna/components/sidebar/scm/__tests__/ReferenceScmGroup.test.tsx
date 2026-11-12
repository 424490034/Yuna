/**
 * ReferenceScmGroup 测试：丢弃与暂存冲突确认文案的路由。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../i18n';
import { ReferenceScmGroup } from '../../ReferenceScmGroup';
import type { ReferenceScmActions } from '../scmGroupTypes';

// 文件图标桩：避免引入 react-dom/server
jest.mock('../../../common/fileTypeIcons', () => ({
	FileTypeIcon: ({ fileName, isDirectory }: { fileName: string; isDirectory: boolean }) => (
		<span data-testid="file-icon">{isDirectory ? `dir:${fileName}` : `file:${fileName}`}</span>
	),
}));

// 提交输入桩：避开 Monaco 编辑器
jest.mock('../ScmCommitInput', () => ({
	ScmCommitInput: (props: { branch: string }) => <textarea data-testid="commit-input" data-branch={props.branch} />,
}));

// 主题弹窗桩：只保留标题、正文与按钮文案
jest.mock('../../../common/editorThemeModal.styles', () => {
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
		abort: jest.fn(async () => true),
	};
}

/** 渲染参考项目组 */
function renderGroup(paths: string[], pathStatus: Record<string, { xy: string; label: string }>, actions: ReferenceScmActions) {
	return render(
		<I18nProvider>
			<ReferenceScmGroup
				folder={{ rootKey: 'ref1', absPath: 'D:/ref', name: 'ref', kind: 'reference' }}
				shell={undefined}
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

		fireEvent.click(container.querySelector('[data-rel="new.ts"] [data-icon="discard"]') as HTMLElement);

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
});
