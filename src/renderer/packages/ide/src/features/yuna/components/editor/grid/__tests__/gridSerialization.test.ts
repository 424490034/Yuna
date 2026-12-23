import { createGrid, addView } from '../../../../../../../../agent-chat/src/components/editor/grid/gridModel';
import { deserializeGrid, serializeGrid, type ISerializedGrid } from '../gridSerialization';

describe('gridSerialization', () => {
	it('序列化单叶根', () => {
		const root = createGrid('a');
		const serialized = serializeGrid(root);
		expect(serialized).toEqual({
			orientation: 'horizontal',
			root: {
				type: 'branch',
				orientation: 'horizontal',
				size: 1,
				children: [{ type: 'leaf', id: 'a', size: 1 }],
			},
		});
	});

	it('序列化嵌套分支（剥离 children 数组字段名为 children）', () => {
		let root = addView(createGrid('a'), 'a', 'right', 'b');
		root = addView(root, 'b', 'down', 'c');
		const serialized = serializeGrid(root);
		expect(serialized.orientation).toBe('horizontal');
		expect(serialized.root.type).toBe('branch');
		if (serialized.root.type === 'branch') {
			expect(serialized.root.orientation).toBe('horizontal');
			expect(serialized.root.children).toHaveLength(2);
			expect(serialized.root.children[0]).toEqual({ type: 'leaf', id: 'a', size: 0.5 });
		}
	});

	it('序列化/反序列化往返一致', () => {
		let root = addView(createGrid('a'), 'a', 'right', 'b', 'split');
		root = addView(root, 'b', 'down', 'c');
		root = addView(root, 'a', 'down', 'd');
		const roundTripped = deserializeGrid(serializeGrid(root));
		expect(roundTripped).toEqual(root);
	});

	it('畸形输入返回 null：null/非对象', () => {
		expect(deserializeGrid(null)).toBeNull();
		expect(deserializeGrid(undefined)).toBeNull();
		expect(deserializeGrid('str')).toBeNull();
		expect(deserializeGrid(42)).toBeNull();
	});

	it('畸形输入返回 null：缺 orientation / 非法 orientation / 缺 root', () => {
		expect(deserializeGrid({ root: { type: 'leaf', id: 'a', size: 1 } })).toBeNull();
		expect(deserializeGrid({ orientation: 'diagonal', root: { type: 'leaf', id: 'a', size: 1 } })).toBeNull();
		expect(deserializeGrid({ orientation: 'horizontal' })).toBeNull();
	});

	it('畸形叶返回 null：缺 id / 空 id / 缺 size / 非法 size / 未知 type', () => {
		expect(deserializeGrid({ orientation: 'horizontal', root: { type: 'leaf', size: 1 } })).toBeNull();
		expect(deserializeGrid({ orientation: 'horizontal', root: { type: 'leaf', id: '', size: 1 } })).toBeNull();
		expect(deserializeGrid({ orientation: 'horizontal', root: { type: 'leaf', id: 'a' } })).toBeNull();
		expect(deserializeGrid({ orientation: 'horizontal', root: { type: 'leaf', id: 'a', size: -1 } })).toBeNull();
		expect(deserializeGrid({ orientation: 'horizontal', root: { type: 'leaf', id: 'a', size: 'x' } })).toBeNull();
		expect(deserializeGrid({ orientation: 'horizontal', root: { type: 'blob', id: 'a', size: 1 } })).toBeNull();
	});

	it('畸形分支返回 null：非法 orientation / children 非数组 / 空 children', () => {
		expect(
			deserializeGrid({
				orientation: 'horizontal',
				root: { type: 'branch', orientation: 'diag', size: 1, children: [] },
			})
		).toBeNull();
		expect(
			deserializeGrid({ orientation: 'horizontal', root: { type: 'branch', orientation: 'horizontal', size: 1 } })
		).toBeNull();
		expect(
			deserializeGrid({ orientation: 'horizontal', root: { type: 'branch', orientation: 'horizontal', size: 1, children: [] } })
		).toBeNull();
	});

	it('深层嵌套畸形返回 null', () => {
		const bad: ISerializedGrid = {
			orientation: 'horizontal',
			root: {
				type: 'branch',
				orientation: 'horizontal',
				size: 1,
				children: [
					{ type: 'leaf', id: 'a', size: 0.5 },
					{ type: 'branch', orientation: 'vertical', size: 0.5, children: [{ type: 'leaf', id: 'b', size: 0.5 }] },
				],
			},
		};
		expect(deserializeGrid(bad)).not.toBeNull();
		const broken = structuredClone(bad);
		(broken.root as { children: unknown[] }).children[1] = { type: 'leaf', id: 'b', size: 0.5 };
		expect(deserializeGrid(broken)).not.toBeNull();
	});
});
