import { applyEditorLayout, type EditorPartLayout } from '../../../../../../../../agent-chat/src/components/editor/grid/applyLayout';
import { addView, createGrid, type GridBranch } from '../../../../../../../../agent-chat/src/components/editor/grid/gridModel';

/** 前序叶 id 序列（测试辅助） */
function leafIds(branch: GridBranch): string[] {
	const out: string[] = [];
	const walk = (n: GridBranch): void => {
		for (const c of n.children) {
			if (c.type === 'leaf') out.push(c.id);
			else walk(c);
		}
	};
	walk(branch);
	return out;
}

describe('applyEditorLayout', () => {
	it('单栏：所有现有组收进单叶预设（组数保持由服务层决定）', () => {
		let root = addView(createGrid('g1'), 'g1', 'right', 'g2');
		root = addView(root, 'g2', 'down', 'g3');
		const applied = applyEditorLayout(root, { orientation: 'horizontal', groups: [{}] });
		// 单叶预设消耗首个现有组 id
		expect(leafIds(applied)).toEqual(['g1']);
	});

	it('两列：新组补齐并均分', () => {
		const root = createGrid('g1');
		const applied = applyEditorLayout(root, { orientation: 'horizontal', groups: [{}, {}] });
		expect(leafIds(applied)).toEqual(['g1', 'g2']);
		expect(applied.orientation).toBe('horizontal');
	});

	it('2x2 网格：两行两列嵌套结构', () => {
		const root = createGrid('g1');
		const layout: EditorPartLayout = {
			orientation: 'horizontal',
			groups: [{ orientation: 'vertical', groups: [{}, {}] }, { orientation: 'vertical', groups: [{}, {}] }],
		};
		const applied = applyEditorLayout(root, layout);
		expect(leafIds(applied)).toEqual(['g1', 'g2', 'g3', 'g4']);
		// 根 horizontal 两分支各含 2 叶
		expect(applied.children.length).toBe(2);
	});

	it('现有组按序迁移进新叶（保序，多组合并到最后叶）', () => {
		const root = addView(createGrid('g1'), 'g1', 'right', 'g2');
		const applied = applyEditorLayout(root, { orientation: 'horizontal', groups: [{}, {}, {}] });
		expect(leafIds(applied)).toEqual(['g1', 'g2', 'g3']);
	});

	it('三行：根 vertical 三叶', () => {
		const root = createGrid('g1');
		const applied = applyEditorLayout(root, { orientation: 'vertical', groups: [{}, {}, {}] });
		expect(leafIds(applied)).toEqual(['g1', 'g2', 'g3']);
		expect(applied.orientation).toBe('vertical');
	});
});
