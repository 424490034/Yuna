/**
 * 参考项目 rootKey 在 segments ↔ parts 之间透传的往返测试。
 *
 * 背景：多根工作区中参考项目的路径相对其自身根，需携带 rootKey 供主进程按根解析；
 * wire/content 文本保持不变（仍为 `@<相对路径>`）。
 */
import {
	deriveContentFromParts,
	partsToSegments,
	segmentsToParts,
	type FileRefPart,
} from '../../../../../../agent-chat/src/utils/messageParts';
import type { ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';

describe('messageParts rootKey 透传', () => {
	it('segmentsToParts 将参考项目 rootKey 写入 file_ref', () => {
		const segments: ComposerSegment[] = [
			{ id: 'f1', kind: 'file', path: 'src/a.ts', rootKey: 'd:/code/ref' },
		];
		const parts = segmentsToParts(segments);
		expect(parts).toEqual([
			{ kind: 'file_ref', relPath: 'src/a.ts', rootKey: 'd:/code/ref' },
		]);
	});

	it('segmentsToParts 主项目（无 rootKey）不写入该字段', () => {
		const segments: ComposerSegment[] = [{ id: 'f1', kind: 'file', path: 'src/a.ts' }];
		const parts = segmentsToParts(segments);
		expect(parts).toEqual([{ kind: 'file_ref', relPath: 'src/a.ts' }]);
		expect((parts[0] as FileRefPart).rootKey).toBeUndefined();
	});

	it('partsToSegments 还原 rootKey（目录引用往返一致）', () => {
		const segments: ComposerSegment[] = [
			{ id: 'f1', kind: 'file', path: 'pkg/index.ts', isDirectory: true, rootKey: 'd:/code/ref' },
		];
		const back = partsToSegments(segmentsToParts(segments));
		expect(back).toHaveLength(1);
		expect(back[0]).toMatchObject({
			kind: 'file',
			path: 'pkg/index.ts',
			isDirectory: true,
			rootKey: 'd:/code/ref',
		});
	});

	it('主项目往返不带 rootKey', () => {
		const segments: ComposerSegment[] = [
			{ id: 'f1', kind: 'file', path: 'src/a.ts', isDirectory: true },
		];
		const back = partsToSegments(segmentsToParts(segments));
		expect(back[0]).toMatchObject({ kind: 'file', path: 'src/a.ts', isDirectory: true });
		expect((back[0] as { rootKey?: string }).rootKey).toBeUndefined();
	});

	it('deriveContentFromParts 不因 rootKey 改变 wire（仍为 @相对路径）', () => {
		const parts = segmentsToParts([
			{ id: 'f1', kind: 'file', path: 'src/a.ts', rootKey: 'd:/code/ref' },
		]);
		expect(deriveContentFromParts(parts)).toBe('@src/a.ts');
	});
});
