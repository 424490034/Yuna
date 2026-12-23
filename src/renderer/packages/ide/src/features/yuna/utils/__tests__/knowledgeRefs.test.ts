// info 知识库引用（整库 / 文档）在 segments ↔ parts 间的双向转换测试

import {
	collectKnowledgeBaseIds,
	collectKnowledgeItemIds,
	deriveContentFromParts,
	partsToSegments,
	segmentsToParts,
} from '../../../../../../agent-chat/src/utils/messageParts';
import {
	segmentsContentKey,
	segmentsToWireText,
	type ComposerSegment,
} from '../../../../../../agent-chat/src/utils/composerSegments';

describe('知识库引用 segments ↔ parts', () => {
	it('整库段转换为 knowledge_base_ref part', () => {
		const segments: ComposerSegment[] = [
			{ id: 's1', kind: 'knowledge_base', baseId: 7, name: '发布手册' },
		];
		expect(segmentsToParts(segments)).toEqual([
			{ kind: 'knowledge_base_ref', baseId: 7, name: '发布手册' },
		]);
	});

	it('文档段转换为 knowledge_item_ref part', () => {
		const segments: ComposerSegment[] = [
			{ id: 's1', kind: 'knowledge_item', itemId: 'item-9', baseId: 7, name: '上线流程.md' },
		];
		expect(segmentsToParts(segments)).toEqual([
			{ kind: 'knowledge_item_ref', itemId: 'item-9', baseId: 7, name: '上线流程.md' },
		]);
	});

	it('parts 反向还原为 segments', () => {
		const parts = [
			{ kind: 'knowledge_base_ref' as const, baseId: 3, name: 'A' },
			{ kind: 'knowledge_item_ref' as const, itemId: 'i1', baseId: 3, name: 'B.md' },
		];
		const segments = partsToSegments(parts);
		expect(segments.map((s) => s.kind)).toEqual(['knowledge_base', 'knowledge_item']);
		expect(segments[0]).toMatchObject({ kind: 'knowledge_base', baseId: 3, name: 'A' });
		expect(segments[1]).toMatchObject({
			kind: 'knowledge_item',
			itemId: 'i1',
			baseId: 3,
			name: 'B.md',
		});
	});

	it('collect 提取去重且无引用时返回 undefined', () => {
		const parts = [
			{ kind: 'knowledge_base_ref' as const, baseId: 3, name: 'A' },
			{ kind: 'knowledge_base_ref' as const, baseId: 3, name: 'A' },
			{ kind: 'knowledge_item_ref' as const, itemId: 'i1', baseId: 3, name: 'B.md' },
			{ kind: 'knowledge_item_ref' as const, itemId: 'i1', baseId: 3, name: 'B.md' },
		];
		expect(collectKnowledgeBaseIds(parts)).toEqual([3]);
		expect(collectKnowledgeItemIds(parts)).toEqual(['i1']);
		expect(collectKnowledgeBaseIds(undefined)).toBeUndefined();
		expect(collectKnowledgeItemIds([])).toBeUndefined();
	});

	it('content 缓存包含知识库 wire', () => {
		const parts = [
			{ kind: 'knowledge_base_ref' as const, baseId: 3, name: 'A' },
			{ kind: 'knowledge_item_ref' as const, itemId: 'i1', baseId: 3, name: 'B.md' },
		];
		expect(deriveContentFromParts(parts)).toContain('@kb:3');
		expect(deriveContentFromParts(parts)).toContain('@kbi:i1');
	});

	it('内容键与 wire 反映知识库引用（同库判等，名称不参与）', () => {
		const a: ComposerSegment[] = [{ id: 'x', kind: 'knowledge_base', baseId: 5, name: 'A' }];
		const b: ComposerSegment[] = [{ id: 'y', kind: 'knowledge_base', baseId: 5, name: 'A2' }];
		expect(segmentsContentKey(a)).toBe(segmentsContentKey(b));
		expect(segmentsToWireText(a)).toBe('@kb:5');
	});
});
