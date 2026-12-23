/**
 * composerSegments 中 rootKey 的语义测试。
 *
 * 背景：参考项目引用需按 rootKey 区分身份，同时 wire 文本必须保持不变。
 */
import { segmentsContentKey, segmentsToWireText, type ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';

describe('composerSegments rootKey 语义', () => {
	it('segmentsContentKey 相同路径不同 rootKey 不相等', () => {
		const main: ComposerSegment[] = [{ id: 'a', kind: 'file', path: 'src/a.ts' }];
		const ref: ComposerSegment[] = [
			{ id: 'b', kind: 'file', path: 'src/a.ts', rootKey: 'd:/code/ref' },
		];
		expect(segmentsContentKey(main)).not.toBe(segmentsContentKey(ref));
	});

	it('segmentsContentKey 同 rootKey 同路径相等（忽略 segment id）', () => {
		const a: ComposerSegment[] = [
			{ id: 'a', kind: 'file', path: 'src/a.ts', rootKey: 'd:/code/ref' },
		];
		const b: ComposerSegment[] = [
			{ id: 'b', kind: 'file', path: 'src/a.ts', rootKey: 'd:/code/ref' },
		];
		expect(segmentsContentKey(a)).toBe(segmentsContentKey(b));
	});

	it('segmentsToWireText 不因 rootKey 改变（仍为 @相对路径）', () => {
		const ref: ComposerSegment[] = [
			{ id: 'b', kind: 'file', path: 'src/a.ts', rootKey: 'd:/code/ref' },
		];
		expect(segmentsToWireText(ref)).toBe('@src/a.ts');
	});
});
