import type { MouseEvent as ReactMouseEvent } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ScmGroupHeader, type ScmGroupHeaderProps } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmGroupHeader';
import { ScmResourceRow, type ScmResourceRowLabels, type ScmResourceRowProps } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmResourceRow';
import { ScmResourceTree, type ScmResourceTreeProps, type ScmResourceTreeSelection } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmResourceTree';
import type { ScmGroup, ScmResource } from '../../../../../../../../agent-chat/src/components/sidebar/scm/types';

// 文件图标桩：避免引入 react-dom/server
jest.mock('../../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: ({ fileName, isDirectory }: { fileName: string; isDirectory: boolean }) => (
		<span data-testid="file-icon">{isDirectory ? `dir:${fileName}` : `file:${fileName}`}</span>
	),
}));

// 图标桩：只保留测试需要的标识类
jest.mock('../../../../../../../../agent-chat/src/components/common/icons', () => ({
	IconChevron: ({ className }: { className?: string }) => <span data-testid="chevron" className={className} />,
	IconPlus: () => <span data-testid="icon-add" />,
	IconCloseSmall: () => <span data-testid="icon-remove" />,
	IconTrash: () => <span data-testid="icon-discard" />,
	IconDiff: () => <span data-testid="icon-diff" />,
}));

/** 行内操作文案 */
const ROW_LABELS: ScmResourceRowLabels = {
	openChange: 'Open Change',
	openFile: 'Open File',
	stage: 'Stage',
	unstage: 'Unstage',
	discard: 'Discard',
};

/** 文件夹无障碍文案 */
const TREE_LABELS = { folder: 'Folder', expand: 'Expand', collapse: 'Collapse' };

/** 构造资源 */
function makeResource(rel: string, overrides: Partial<ScmResource> = {}): ScmResource {
	return { rel, xy: ' M', label: 'M', state: 'workingTree', ...overrides };
}

/** 构造分组 */
function makeGroup(resources: ScmResource[], id: ScmGroup['id'] = 'workingTree'): ScmGroup {
	return { id, labelKey: 'scm.unstaged', resources, collapsedByDefault: false, multiDiff: true };
}

/** 构造选择上下文 */
function makeSelection(overrides: Partial<ScmResourceTreeSelection> = {}): ScmResourceTreeSelection {
	return {
		selected: new Set<string>(),
		focusRel: null,
		onRowClick: jest.fn(),
		onMoveFocus: jest.fn(),
		onSelectAll: jest.fn(),
		onClear: jest.fn(),
		...overrides,
	};
}

/** 构造行入参 */
function makeRowProps(
	resource: ScmResource,
	overrides: Partial<ScmResourceRowProps> = {},
): ScmResourceRowProps {
	const noop = () => undefined;
	return {
		resource,
		depth: 0,
		showDir: true,
		selected: false,
		focused: false,
		hasSelectionContext: true,
		labels: ROW_LABELS,
		onSelect: noop,
		onOpenChange: noop,
		onOpenFile: noop,
		onContextMenu: noop,
		...overrides,
	};
}

/** 渲染资源树并返回容器与最终入参 */
function renderTree(
	group: ScmGroup,
	selection: ScmResourceTreeSelection,
	overrides: Partial<ScmResourceTreeProps> = {},
) {
	const props: ScmResourceTreeProps = {
		group,
		viewMode: 'tree',
		sortKey: 'path',
		selection,
		labels: TREE_LABELS,
		emptyLabel: 'No changes',
		onRangeSelect: jest.fn(),
		onToggleFocus: jest.fn(),
		renderRow: (resource, depth, showDir) => (
			<ScmResourceRow
				resource={resource}
				depth={depth}
				showDir={showDir}
				selected={selection.selected.has(resource.rel)}
				focused={selection.focusRel === resource.rel}
				hasSelectionContext
				labels={ROW_LABELS}
				onSelect={(event) => selection.onRowClick(resource.rel, event)}
				onOpenChange={jest.fn()}
				onOpenFile={jest.fn()}
				onContextMenu={jest.fn()}
			/>
		),
		...overrides,
	};
	const view = render(<ScmResourceTree {...props} />);
	return { ...view, props };
}

/** 读取行路径顺序 */
function rowRels(container: HTMLElement): Array<string | null> {
	return Array.from(container.querySelectorAll('.ref-scmv-row')).map((el) => el.getAttribute('data-rel'));
}

describe('ScmResourceTree 树模式', () => {
	it('渲染嵌套目录并压缩单子目录链', () => {
		const group = makeGroup([
			makeResource('src/foo/bar/one.ts'),
			makeResource('src/foo/bar/two.ts'),
			makeResource('top.md'),
		]);
		const { container } = renderTree(group, makeSelection());

		const folder = container.querySelector('[data-dir="src/foo/bar"]');
		expect(folder).not.toBeNull();
		expect(folder).toHaveClass('ref-scmv-dir-row');
		expect(rowRels(container)).toEqual(['src/foo/bar/one.ts', 'src/foo/bar/two.ts', 'top.md']);
		const firstRow = container.querySelector('[data-rel="src/foo/bar/one.ts"]');
		expect(firstRow?.querySelectorAll('.ref-scmv-indent-guide')).toHaveLength(1);
		expect(container.querySelector('[data-rel="top.md"]')?.querySelectorAll('.ref-scmv-indent-guide')).toHaveLength(0);
	});

	it('按目录优先与深度渲染层级缩进', () => {
		const group = makeGroup([
			makeResource('src/a.ts'),
			makeResource('src/nested/b.ts'),
			makeResource('top.md'),
		]);
		const { container } = renderTree(group, makeSelection());

		expect(rowRels(container)).toEqual(['src/nested/b.ts', 'src/a.ts', 'top.md']);
		expect(container.querySelector('[data-rel="src/nested/b.ts"]')?.querySelectorAll('.ref-scmv-indent-guide')).toHaveLength(2);
	});

	it('渲染目录动作并传入目录下文件路径', () => {
		const renderFolderActions = jest.fn(() => <button type="button" data-testid="folder-action" />);
		const group = makeGroup([makeResource('src/a.ts'), makeResource('src/b.ts')]);
		const { container } = renderTree(group, makeSelection(), { renderFolderActions });

		expect(renderFolderActions).toHaveBeenCalledWith(['src/a.ts', 'src/b.ts']);
		expect(container.querySelector('.ref-scmv-dir-actions')).not.toBeNull();
	});

	it('空分组渲染空态文案', () => {
		const { container } = renderTree(makeGroup([]), makeSelection());
		expect(container.querySelector('.ref-scmv-group-empty')).toHaveTextContent('No changes');
	});
});

describe('ScmResourceTree 列表模式', () => {
	it('按名称排序并展示目录次级文本', () => {
		const group = makeGroup([makeResource('b/z.ts'), makeResource('a.ts'), makeResource('c.ts')]);
		const { container } = renderTree(group, makeSelection(), { viewMode: 'list', sortKey: 'name' });

		expect(container.querySelector('.ref-scmv-tree')).toHaveClass('is-list');
		expect(rowRels(container)).toEqual(['a.ts', 'c.ts', 'b/z.ts']);
		expect(container.querySelectorAll('.ref-scmv-indent-guide')).toHaveLength(0);
		expect(container.querySelector('[data-rel="b/z.ts"] .ref-scmv-row-dir')).toHaveTextContent('b');
	});
});

describe('ScmResourceRow 展示', () => {
	it('删除状态文件名使用删除线类', () => {
		const resource = makeResource('src/deleted.ts', { xy: ' D', label: 'D' });
		render(<ScmResourceRow {...makeRowProps(resource)} />);

		expect(screen.getByText('deleted.ts')).toHaveClass('is-deleted');
	});

	it('按徽标字母映射颜色变体并处理冲突文本', () => {
		const cases: Array<{ label: string; className: string; text: string; state?: ScmResource['state'] }> = [
			{ label: 'M', className: 'ref-scmv-row-badge--m', text: 'M' },
			{ label: 'A', className: 'ref-scmv-row-badge--a', text: 'A' },
			{ label: 'D', className: 'ref-scmv-row-badge--d', text: 'D' },
			{ label: 'U', className: 'ref-scmv-row-badge--u', text: 'U' },
			{ label: 'R', className: 'ref-scmv-row-badge--r', text: 'R' },
			{ label: 'C', className: 'ref-scmv-row-badge--misc', text: 'C' },
			{ label: 'U', className: 'ref-scmv-row-badge--u', text: '!', state: 'merge' },
		];
		const { container } = render(
			<>
				{cases.map((item, index) => (
					<ScmResourceRow
						key={`${item.label}-${index}`}
						{...makeRowProps(makeResource(`f${index}.ts`, { label: item.label, state: item.state ?? 'workingTree' }))}
					/>
				))}
			</>,
		);

		const badges = Array.from(container.querySelectorAll('.ref-scmv-row-badge'));
		expect(badges).toHaveLength(cases.length);
		badges.forEach((badge, index) => {
			expect(badge).toHaveClass(cases[index]!.className);
			expect(badge).toHaveTextContent(cases[index]!.text);
		});
	});
});

describe('ScmResourceRow 交互', () => {
	it('行内动作分别触发对应回调且不触发行选择', () => {
		const onSelect = jest.fn();
		const onOpenChange = jest.fn();
		const onOpenFile = jest.fn();
		const onStage = jest.fn();
		const onUnstage = jest.fn();
		const { container } = render(
			<ScmResourceRow
				{...makeRowProps(makeResource('src/a.ts'), {
					onSelect,
					onOpenChange,
					onOpenFile,
					onStage,
					onUnstage,
				})}
			/>,
		);
		const row = container.querySelector('.ref-scmv-row') as HTMLElement;

		fireEvent.click(row.querySelector('[data-icon="stage"]') as HTMLElement);
		fireEvent.click(row.querySelector('[data-icon="unstage"]') as HTMLElement);
		fireEvent.click(row.querySelector('[data-icon="open-file"]') as HTMLElement);

		expect(onStage).toHaveBeenCalledTimes(1);
		expect(onUnstage).toHaveBeenCalledTimes(1);
		expect(onOpenFile).toHaveBeenCalledTimes(1);
		expect(onSelect).not.toHaveBeenCalled();
	});

	it('中键触发中键回调且不选择、不打开', () => {
		const onSelect = jest.fn();
		const onOpenChange = jest.fn();
		const onMiddleClick = jest.fn();
		const { container } = render(
			<ScmResourceRow
				{...makeRowProps(makeResource('src/a.ts'), { onSelect, onOpenChange, onMiddleClick })}
			/>,
		);
		const row = container.querySelector('.ref-scmv-row') as HTMLElement;

		fireEvent.click(row, { button: 1 });

		expect(onMiddleClick).toHaveBeenCalledTimes(1);
		expect(onSelect).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it('普通点击选择并打开，修饰键点击只选择', () => {
		const onSelect = jest.fn();
		const onOpenChange = jest.fn();
		const { container } = render(
			<ScmResourceRow {...makeRowProps(makeResource('src/a.ts'), { onSelect, onOpenChange })} />,
		);
		const row = container.querySelector('.ref-scmv-row') as HTMLElement;

		fireEvent.click(row);
		expect(onSelect).toHaveBeenCalledTimes(1);
		expect(onOpenChange).toHaveBeenCalledTimes(1);

		onSelect.mockClear();
		onOpenChange.mockClear();
		fireEvent.click(row, { ctrlKey: true });
		fireEvent.click(row, { metaKey: true });
		fireEvent.click(row, { shiftKey: true });
		expect(onSelect).toHaveBeenCalledTimes(3);
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it('右键只触发上下文菜单回调', () => {
		const onSelect = jest.fn();
		const onOpenChange = jest.fn();
		const onContextMenu = jest.fn((event: ReactMouseEvent) => event.preventDefault());
		const { container } = render(
			<ScmResourceRow
				{...makeRowProps(makeResource('src/a.ts'), { onSelect, onOpenChange, onContextMenu })}
			/>,
		);
		const row = container.querySelector('.ref-scmv-row') as HTMLElement;

		fireEvent.contextMenu(row);

		expect(onContextMenu).toHaveBeenCalledTimes(1);
		expect(onSelect).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it('键盘 Enter 打开更改，Space 不触发任何动作', () => {
		const onSelect = jest.fn();
		const onOpenChange = jest.fn();
		const { container } = render(
			<ScmResourceRow {...makeRowProps(makeResource('src/a.ts'), { onSelect, onOpenChange })} />,
		);
		const row = container.querySelector('.ref-scmv-row') as HTMLElement;

		fireEvent.keyDown(row, { key: 'Enter' });
		expect(onOpenChange).toHaveBeenCalledTimes(1);

		fireEvent.keyDown(row, { key: ' ' });
		expect(onSelect).not.toHaveBeenCalled();
		expect(onOpenChange).toHaveBeenCalledTimes(1);
	});
});

describe('ScmResourceTree 键盘导览', () => {
	it('方向键、Home、End、PageUp、PageDown 移动焦点', () => {
		const group = makeGroup([makeResource('src/a.ts'), makeResource('src/b.ts'), makeResource('c.ts')]);
		const cases: Array<{ key: string; from: string; expected: string }> = [
			{ key: 'ArrowDown', from: 'src/a.ts', expected: 'src/b.ts' },
			{ key: 'ArrowUp', from: 'src/a.ts', expected: 'src' },
			{ key: 'Home', from: 'src/a.ts', expected: 'src' },
			{ key: 'End', from: 'src/a.ts', expected: 'c.ts' },
			{ key: 'PageDown', from: 'src/a.ts', expected: 'c.ts' },
			{ key: 'PageUp', from: 'src/a.ts', expected: 'src' },
		];

		for (const item of cases) {
			const selection = makeSelection({ focusRel: item.from });
			const { container } = renderTree(group, selection);
			fireEvent.keyDown(container.querySelector('.ref-scmv-tree') as HTMLElement, { key: item.key });
			expect(selection.onMoveFocus).toHaveBeenLastCalledWith(item.expected);
		}
	});

	it('Shift 方向键触发范围选择', () => {
		const group = makeGroup([makeResource('src/a.ts'), makeResource('src/b.ts')]);
		const selection = makeSelection({ focusRel: 'src/a.ts' });
		const onRangeSelect = jest.fn();
		const { container } = renderTree(group, selection, { onRangeSelect });
		const tree = container.querySelector('.ref-scmv-tree') as HTMLElement;

		fireEvent.keyDown(tree, { key: 'ArrowDown', shiftKey: true });

		expect(onRangeSelect).toHaveBeenCalledWith('src/b.ts');
		expect(selection.onMoveFocus).toHaveBeenLastCalledWith('src/b.ts');
	});

	it('Ctrl+A 全选、Escape 清空、Ctrl+Space 切换焦点选中', () => {
		const group = makeGroup([makeResource('a.ts')]);
		const selection = makeSelection({ focusRel: 'a.ts' });
		const onToggleFocus = jest.fn();
		const { container } = renderTree(group, selection, { onToggleFocus });
		const tree = container.querySelector('.ref-scmv-tree') as HTMLElement;

		fireEvent.keyDown(tree, { key: 'a', ctrlKey: true });
		expect(selection.onSelectAll).toHaveBeenCalledTimes(1);

		fireEvent.keyDown(tree, { key: 'Escape' });
		expect(selection.onClear).toHaveBeenCalledTimes(1);

		fireEvent.keyDown(tree, { key: ' ', ctrlKey: true });
		expect(onToggleFocus).toHaveBeenCalledWith('a.ts');
	});

	it('Space 折叠/展开焦点目录', () => {
		const group = makeGroup([makeResource('src/a.ts'), makeResource('src/b.ts')]);
		const selection = makeSelection({ focusRel: 'src' });
		const { container } = renderTree(group, selection);
		const tree = container.querySelector('.ref-scmv-tree') as HTMLElement;

		expect(container.querySelector('[data-rel="src/a.ts"]')).not.toBeNull();
		fireEvent.keyDown(tree, { key: ' ' });
		expect(container.querySelector('[data-rel="src/a.ts"]')).toBeNull();

		fireEvent.keyDown(tree, { key: ' ' });
		expect(container.querySelector('[data-rel="src/a.ts"]')).not.toBeNull();
	});

	it('右方向键展开目录或进入首个子级，左方向键折叠或回到父级', () => {
		const group = makeGroup([makeResource('src/a.ts'), makeResource('src/b.ts')]);

		const folderSelection = makeSelection({ focusRel: 'src' });
		const folderView = renderTree(group, folderSelection);
		const folderTree = folderView.container.querySelector('.ref-scmv-tree') as HTMLElement;
		fireEvent.keyDown(folderTree, { key: 'ArrowRight' });
		expect(folderSelection.onMoveFocus).toHaveBeenLastCalledWith('src/a.ts');

		const fileSelection = makeSelection({ focusRel: 'src/a.ts' });
		const fileView = renderTree(group, fileSelection);
		const fileTree = fileView.container.querySelector('.ref-scmv-tree') as HTMLElement;
		fireEvent.keyDown(fileTree, { key: 'ArrowLeft' });
		expect(fileSelection.onMoveFocus).toHaveBeenLastCalledWith('src');

		const collapseSelection = makeSelection({ focusRel: 'src' });
		const collapseView = renderTree(group, collapseSelection);
		const collapseTree = collapseView.container.querySelector('.ref-scmv-tree') as HTMLElement;
		fireEvent.keyDown(collapseTree, { key: 'ArrowLeft' });
		expect(collapseView.container.querySelector('[data-rel="src/a.ts"]')).toBeNull();
	});

	it('首字符前缀匹配跳转焦点', () => {
		const group = makeGroup([makeResource('apple.ts'), makeResource('banana.ts'), makeResource('cherry.ts')]);
		const selection = makeSelection({ focusRel: 'apple.ts' });
		const { container } = renderTree(group, selection);
		const tree = container.querySelector('.ref-scmv-tree') as HTMLElement;

		fireEvent.keyDown(tree, { key: 'b' });
		expect(selection.onMoveFocus).toHaveBeenLastCalledWith('banana.ts');
	});

	it('连续字符输入在前缀缓冲内匹配', () => {
		const group = makeGroup([makeResource('apple.ts'), makeResource('banana.ts'), makeResource('cherry.ts')]);
		const selection = makeSelection({ focusRel: 'apple.ts' });
		const { container } = renderTree(group, selection);
		const tree = container.querySelector('.ref-scmv-tree') as HTMLElement;

		fireEvent.keyDown(tree, { key: 'c' });
		fireEvent.keyDown(tree, { key: 'h' });
		expect(selection.onMoveFocus).toHaveBeenLastCalledWith('cherry.ts');
	});
});

describe('ScmResourceTree 自动定位', () => {
	const scrollIntoView = jest.fn();
	let rafSpy: jest.SpyInstance;
	let cafSpy: jest.SpyInstance;

	beforeEach(() => {
		Element.prototype.scrollIntoView = scrollIntoView;
		scrollIntoView.mockReset();
		rafSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
			return window.setTimeout(() => callback(Date.now()), 0) as unknown as number;
		});
		cafSpy = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => {
			window.clearTimeout(handle);
		});
	});

	afterEach(() => {
		rafSpy.mockRestore();
		cafSpy.mockRestore();
	});

	it('树模式展开祖先目录后滚动并聚焦目标行', async () => {
		const group = makeGroup([makeResource('src/nested/a.ts'), makeResource('src/nested/b.ts')]);
		const selection = makeSelection({ focusRel: 'src/nested' });
		const { container, props, rerender } = renderTree(group, selection);

		fireEvent.keyDown(container.querySelector('.ref-scmv-tree') as HTMLElement, { key: 'ArrowLeft' });
		expect(container.querySelector('[data-rel="src/nested/a.ts"]')).toBeNull();

		rerender(<ScmResourceTree {...props} revealRel="src/nested/a.ts" revealToken={1} />);
		await waitFor(() => expect(selection.onMoveFocus).toHaveBeenCalledWith('src/nested/a.ts'));
		expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
	});

	it('列表模式直接滚动并聚焦目标行', async () => {
		const group = makeGroup([makeResource('b.ts'), makeResource('a.ts')]);
		const selection = makeSelection();
		renderTree(group, selection, { viewMode: 'list', revealRel: 'a.ts', revealToken: 1 });

		await waitFor(() => expect(selection.onMoveFocus).toHaveBeenCalledWith('a.ts'));
		expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
	});

	it('目标行不在本组时不做定位', async () => {
		const group = makeGroup([makeResource('a.ts')]);
		const selection = makeSelection();
		renderTree(group, selection, { revealRel: 'missing.ts', revealToken: 1 });

		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		expect(selection.onMoveFocus).not.toHaveBeenCalled();
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});

describe('ScmGroupHeader', () => {
	/** 构造分组头入参 */
	function makeHeaderProps(overrides: Partial<ScmGroupHeaderProps> = {}): ScmGroupHeaderProps {
		return {
			group: makeGroup([makeResource('a.ts')]),
			collapsed: false,
			label: 'Changes',
			onToggle: jest.fn(),
			actions: [],
			...overrides,
		};
	}

	it('点击头部与键盘 Enter/Space 切换折叠', () => {
		const onToggle = jest.fn();
		const { container } = render(<ScmGroupHeader {...makeHeaderProps({ onToggle })} />);
		const head = container.querySelector('.ref-scmv-group-head') as HTMLElement;

		fireEvent.click(head);
		fireEvent.keyDown(head, { key: 'Enter' });
		fireEvent.keyDown(head, { key: ' ' });

		expect(onToggle).toHaveBeenCalledTimes(3);
	});

	it('动作按钮阻止冒泡并触发自身回调', () => {
		const onToggle = jest.fn();
		const onAdd = jest.fn();
		const { container } = render(
			<ScmGroupHeader
				{...makeHeaderProps({
					onToggle,
					actions: [{ key: 'add', title: 'Stage All', icon: 'add', onClick: onAdd }],
				})}
			/>,
		);

		const button = container.querySelector('[data-icon="add"]') as HTMLElement;
		fireEvent.click(button);

		expect(onAdd).toHaveBeenCalledTimes(1);
		expect(onToggle).not.toHaveBeenCalled();
		expect(button).toHaveAttribute('aria-label', 'Stage All');
	});

	it('右键触发上下文菜单回调', () => {
		const onContextMenu = jest.fn((event: ReactMouseEvent) => event.preventDefault());
		const { container } = render(<ScmGroupHeader {...makeHeaderProps({ onContextMenu })} />);
		const head = container.querySelector('.ref-scmv-group-head') as HTMLElement;

		fireEvent.contextMenu(head);
		expect(onContextMenu).toHaveBeenCalledTimes(1);
	});
});
