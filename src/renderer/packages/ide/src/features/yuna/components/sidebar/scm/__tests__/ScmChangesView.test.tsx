/**
 * ScmChangesView 测试：仓库头、输入行、动作行、四个分组与空态组合渲染。
 */

import type { ChangeEvent, TextareaHTMLAttributes } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { ScmCommitInputProps } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmCommitInput';
import { ScmChangesView, type ScmChangesViewProps } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmChangesView';
import type { ScmGroup, ScmGroupId, ScmRepositoryModel, ScmResource } from '../../../../../../../../agent-chat/src/components/sidebar/scm/types';

// 文件图标桩：避免引入 react-dom/server
jest.mock('../../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: ({ fileName, isDirectory }: { fileName: string; isDirectory: boolean }) => (
		<span data-testid="file-icon">{isDirectory ? `dir:${fileName}` : `file:${fileName}`}</span>
	),
}));

// 提交输入桩：避开 Monaco 编辑器，仅回传输入变化
jest.mock('../../../../../../../../agent-chat/src/components/sidebar/scm/ScmCommitInput', () => {
	const react = jest.requireActual<typeof import('react')>('react');
	return {
		ScmCommitInput: (props: ScmCommitInputProps) =>
			react.createElement('textarea', {
				'data-testid': 'commit-input',
				'data-branch': props.branch,
				value: props.value,
				onChange: (event: ChangeEvent<HTMLTextAreaElement>) => props.onChange(event.target.value),
			} as TextareaHTMLAttributes<HTMLTextAreaElement> & {
				'data-testid': string;
				'data-branch': string;
			}),
	};
});

/** 构造资源 */
function makeResource(
	rel: string,
	state: ScmResource['state'],
	overrides: Partial<ScmResource> = {},
): ScmResource {
	return { rel, xy: ' M', label: 'M', state, ...overrides };
}

/** 构造分组 */
function makeGroup(id: ScmGroupId, labelKey: string, resources: ScmResource[]): ScmGroup {
	return { id, labelKey, resources, collapsedByDefault: false, multiDiff: true };
}

/** 构造包含四个分组的仓库模型 */
function makeModel(overrides: Partial<ScmRepositoryModel> = {}): ScmRepositoryModel {
	const groups = [
		makeGroup('merge', 'scm.conflicts', [makeResource('conflict.ts', 'merge', { label: 'U' })]),
		makeGroup('index', 'scm.staged', [makeResource('staged.ts', 'index', { label: 'A' })]),
		makeGroup('workingTree', 'scm.unstaged', [makeResource('a.ts', 'workingTree'), makeResource('b.ts', 'workingTree')]),
		makeGroup('untracked', 'scm.untracked', [makeResource('new.ts', 'untracked', { xy: '??', label: 'U' })]),
	];
	return {
		rootKey: 'main',
		name: 'yuna',
		isRepo: true,
		branch: 'main',
		isDetached: false,
		hasHead: true,
		operation: 'none',
		sync: { hasUpstream: true, ahead: 2, behind: 1, upstream: 'origin/main' },
		groups,
		totalChanges: 5,
		...overrides,
	};
}

/** 构造视图属性 */
function makeProps(overrides: Partial<ScmChangesViewProps> = {}): ScmChangesViewProps {
	const props: ScmChangesViewProps = {
		model: makeModel(),
		repoCollapsed: false,
		onToggleRepo: jest.fn(),
		onMoreRepo: jest.fn(),
		onCheckoutBranch: jest.fn(),
		onSync: jest.fn(),
		input: { value: '', onChange: jest.fn(), onCommit: jest.fn() },
		primary: {
			kind: 'commit',
			action: 'commit',
			label: '提交',
			title: '提交更改',
			icon: 'check',
			disabled: false,
			commitDisabled: false,
			running: false,
			canAmend: true,
			onPrimary: jest.fn(),
			onSelect: jest.fn(),
		},
		viewMode: 'tree',
		sortKey: 'path',
		collapsedGroups: new Set<ScmGroupId>(),
		onToggleGroup: jest.fn(),
		groupActions: () => [],
		onGroupContextMenu: jest.fn(),
		selection: {
			selected: new Set<string>(),
			focusRel: null,
			onRowClick: jest.fn(),
			onMoveFocus: jest.fn(),
			onSelectAll: jest.fn(),
			onClear: jest.fn(),
		},
		labels: { folder: '文件夹', expand: '展开', collapse: '折叠' },
		rowActions: () => ({ onContextMenu: jest.fn() }),
		onOpenChange: jest.fn(),
		onMiddleClick: jest.fn(),
		emptyLabel: '没有更改',
	};
	return { ...props, ...overrides };
}

/** 渲染视图 */
function renderView(props: ScmChangesViewProps = makeProps()) {
	return {
		...render(
			<I18nProvider>
				<ScmChangesView {...props} />
			</I18nProvider>,
		),
		props,
	};
}

describe('ScmChangesView 仓库头', () => {
	it('展示名称、计数、分支、提交文案与同步计数', () => {
		const { container } = renderView();

		expect(container.querySelector('.ref-scmv-repo-name')).toHaveTextContent('yuna');
		expect(container.querySelector('.ref-scmv-repo-count')).toHaveTextContent('5');
		expect(container.querySelector('.ref-scmv-repo-branch')).toHaveTextContent('main');
		expect(container.querySelector('.ref-scmv-sync-count')).toHaveTextContent('↓1');
		expect(container.querySelector('.ref-scmv-sync-count')).toHaveTextContent('↑2');
	});
	it('仓库头点击触发折叠', () => {
		const onToggleRepo = jest.fn();
		const { container } = renderView(makeProps({ onToggleRepo }));

		fireEvent.click(container.querySelector('.ref-scmv-repo-head') as HTMLElement);
		expect(onToggleRepo).toHaveBeenCalledTimes(1);
	});
});

describe('ScmChangesView 提交输入与动作行', () => {
	it('输入行渲染并回传输入变化', () => {
		const props = makeProps();
		renderView(props);
		const input = screen.getByTestId('commit-input');

		expect(input).toHaveAttribute('data-branch', 'main');
		fireEvent.change(input, { target: { value: 'feat: scm' } });
		expect(props.input.onChange).toHaveBeenCalledWith('feat: scm');
	});
	it('主动作点击、菜单选择与修补项显隐', () => {
		const props = makeProps({ primary: { ...makeProps().primary, canAmend: false } });
		const { container } = renderView(props);

		fireEvent.click(container.querySelector('.ref-scmv-action-btn') as HTMLElement);
		expect(props.primary.onPrimary).toHaveBeenCalledTimes(1);

		fireEvent.click(container.querySelector('.ref-scmv-action-more') as HTMLElement);
		expect(screen.getByRole('menuitem', { name: /提交（修补上次提交）/ })).toHaveAttribute('aria-disabled', 'true');
		fireEvent.click(screen.getByRole('menuitem', { name: /提交更改/ }));
		expect(props.primary.onSelect).toHaveBeenCalledWith('commit');
	});
	it('无暂存变更提示渲染选项并转发回调', async () => {
		const root = document.createElement('div');
		root.id = 'root';
		document.body.appendChild(root);
		const onYes = jest.fn();
		renderView(
			makeProps({
				primary: {
					...makeProps().primary,
					smartCommitPrompt: {
						open: true,
						busy: false,
						onYes,
						onAlways: jest.fn(),
						onNever: jest.fn(),
						onCancel: jest.fn(),
					},
				},
			}),
		);

		expect(
			await screen.findByText('没有已暂存的更改。是否要暂存全部更改并直接提交？'),
		).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: '是' }));
		expect(onYes).toHaveBeenCalledTimes(1);
		root.remove();
	});
	it('无暂存变更提示按钮按 是/始终/从不/取消 排列', async () => {
		const root = document.createElement('div');
		root.id = 'root';
		document.body.appendChild(root);
		renderView(
			makeProps({
				primary: {
					...makeProps().primary,
					smartCommitPrompt: {
						open: true,
						busy: false,
						onYes: jest.fn(),
						onAlways: jest.fn(),
						onNever: jest.fn(),
						onCancel: jest.fn(),
					},
				},
			}),
		);

		const dialog = await screen.findByRole('dialog');
		const footerButtons = Array.from(dialog.querySelectorAll('.ant-modal-footer button')).map(
			(button) => button.textContent,
		);
		expect(footerButtons).toEqual(['是', '始终', '从不', '取消']);
		root.remove();
	});
	it('运行中主按钮调用取消回调', () => {
		const onCancel = jest.fn();
		const props = makeProps({
			primary: { ...makeProps().primary, running: true, onCancel },
		});
		const { container } = renderView(props);
		const primary = container.querySelector('.ref-scmv-action-btn') as HTMLElement;

		expect(primary).toHaveAttribute('title', '取消');
		fireEvent.click(primary);
		expect(onCancel).toHaveBeenCalledTimes(1);
	});
});

describe('ScmChangesView 分组', () => {
	it('按固定顺序渲染四个分组头并支持折叠', () => {
		const onToggleGroup = jest.fn();
		const { container } = renderView(
			makeProps({ onToggleGroup, collapsedGroups: new Set<ScmGroupId>(['index']) }),
		);
		const heads = Array.from(container.querySelectorAll('.ref-scmv-group-head'));

		expect(heads.map((head) => head.getAttribute('data-group'))).toEqual([
			'merge',
			'index',
			'workingTree',
			'untracked',
		]);
		expect(container.querySelector('.ref-scmv-group-head.is-collapsed')).not.toBeNull();
		expect(container.querySelector('[data-rel="staged.ts"]')).toBeNull();

		fireEvent.click(heads[0] as HTMLElement);
		expect(onToggleGroup).toHaveBeenCalledWith('merge');
	});
	it('分组动作按钮触发自身回调且不切换折叠', () => {
		const onToggleGroup = jest.fn();
		const onStageAll = jest.fn();
		const props = makeProps({
			onToggleGroup,
			groupActions: () => [
				{ key: 'add', title: '暂存全部', icon: 'add', onClick: onStageAll },
			],
		});
		const { container } = renderView(props);

		fireEvent.click(container.querySelector('[data-icon="add"]') as HTMLElement);
		expect(onStageAll).toHaveBeenCalledTimes(1);
		expect(onToggleGroup).not.toHaveBeenCalled();
	});
	it('资源树渲染全部行并转发打开更改回调', () => {
		const onOpenChange = jest.fn();
		const { container } = renderView(makeProps({ onOpenChange }));
		const rels = Array.from(container.querySelectorAll('.ref-scmv-row')).map((row) =>
			row.getAttribute('data-rel'),
		);

		expect(rels).toEqual(
			expect.arrayContaining(['conflict.ts', 'staged.ts', 'a.ts', 'b.ts', 'new.ts']),
		);

		fireEvent.click(container.querySelector('[data-rel="a.ts"]') as HTMLElement);
		expect(onOpenChange).toHaveBeenCalledWith(expect.objectContaining({ rel: 'a.ts' }));
	});
	it('工作区/未跟踪行内操作按打开、放弃、暂存排列并转发丢弃回调', () => {
		const onDiscard = jest.fn();
		const onStage = jest.fn();
		const { container } = renderView(
			makeProps({
				rowActions: () => ({
					onContextMenu: jest.fn(),
					onStage,
					onDiscard,
				}),
			}),
		);
		const icons = Array.from(
			container.querySelectorAll('[data-rel="a.ts"] .ref-scmv-row-action'),
		).map((node) => node.getAttribute('data-icon'));

		expect(icons).toEqual(['open-file', 'discard', 'stage']);
		fireEvent.click(
			container.querySelector('[data-rel="a.ts"] [data-icon="discard"]') as HTMLElement,
		);
		expect(onDiscard).toHaveBeenCalledTimes(1);
		expect(onStage).not.toHaveBeenCalled();
	});

	it('无分组时展示空态文案', () => {
		const { container } = renderView(
			makeProps({ model: makeModel({ groups: [], totalChanges: 0 }) }),
		);

		expect(container.querySelectorAll('.ref-scmv-group-head')).toHaveLength(0);
		expect(container.querySelector('.ref-scmv-empty')).toHaveTextContent('没有更改');
	});
});
