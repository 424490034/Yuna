// info 知识库 chip → 输入片段回归：+ 菜单整库 chip 与 @ 文档 chip 都回读为结构化片段
import {
	createKnowledgeItemChipElement,
	insertKnowledgeBaseChipAtEnd,
	readSegmentsFromRoot,
	removeKnowledgeBaseChip,
	type FileChipDomHandlers,
} from '../../../../../../agent-chat/src/utils/composerRichDom';
import { segmentsToParts } from '../../../../../../agent-chat/src/utils/messageParts';

// info 文档 chip 图标依赖 react-dom/server（当前测试环境缺 MessageChannel），与回读契约无关
jest.mock('../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));

// info chip DOM 回调桩
function buildHandlers(): FileChipDomHandlers {
	return { onPreview: () => undefined, onStructureChange: () => undefined };
}

describe('知识库 chip 与输入片段同源', () => {
	// info + 菜单勾选整库：末尾插入 chip 后回读为 knowledge_base 片段
	it('整库 chip 回读为 knowledge_base 片段', () => {
		const root = document.createElement('div');
		const added = insertKnowledgeBaseChipAtEnd(root, 12, '产品库', 'seg-kb', buildHandlers());
		expect(added).toBe(true);

		const segments = readSegmentsFromRoot(root);
		const base = segments.find((segment) => segment.kind === 'knowledge_base');
		expect(base).toMatchObject({ id: 'seg-kb', kind: 'knowledge_base', baseId: 12, name: '产品库' });
		expect(segmentsToParts(segments)).toContainEqual({
			kind: 'knowledge_base_ref',
			baseId: 12,
			name: '产品库',
		});
	});

	// info 取消勾选：移除 chip 后不再产生整库片段
	it('移除整库 chip 后不再回读引用', () => {
		const root = document.createElement('div');
		insertKnowledgeBaseChipAtEnd(root, 12, '产品库', 'seg-kb', buildHandlers());
		expect(removeKnowledgeBaseChip(root, 12)).toBe(true);
		const segments = readSegmentsFromRoot(root);
		expect(segments.some((segment) => segment.kind === 'knowledge_base')).toBe(false);
	});

	// info @ 菜单文档 chip：回读为 knowledge_item 片段并派生 knowledge_item_ref
	it('文档 chip 回读为 knowledge_item 片段', () => {
		const root = document.createElement('div');
		root.appendChild(createKnowledgeItemChipElement('seg-kbi', 'item-9', 12, '接口文档.md', buildHandlers()));

		const segments = readSegmentsFromRoot(root);
		const item = segments.find((segment) => segment.kind === 'knowledge_item');
		expect(item).toMatchObject({
			id: 'seg-kbi',
			kind: 'knowledge_item',
			itemId: 'item-9',
			baseId: 12,
			name: '接口文档.md',
		});
		expect(segmentsToParts(segments)).toContainEqual({
			kind: 'knowledge_item_ref',
			itemId: 'item-9',
			baseId: 12,
			name: '接口文档.md',
		});
	});
});
