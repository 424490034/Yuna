/**
 * 输入框片段空白归一化测试。
 *
 * 背景：富文本输入框用 `<br>` 表示换行；插入 chip（文件/命令/技能/知识库）时会在
 * chip 前后留下 `<br>` 占位，回读时 `<br>` 被转成 `\n`，于是产生「仅含换行」的
 * 文本段。已发送气泡按 1 行 clamp（`-webkit-line-clamp`），首行只有换行时，
 * chip 与正文被整体挤到第二行并裁掉，历史气泡最终只剩一个省略号。
 */
import { normalizeComposerSegments, type ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';
import { deriveContentFromParts, partsToSegments, segmentsToParts } from '../../../../../../agent-chat/src/utils/messageParts';
import { readSegmentsFromRoot } from '../../../../../../agent-chat/src/utils/composerRichDom';
import type { UserMessagePart } from '../../../../../../agent-chat/src/utils/messageParts';

describe('composerSegments 空白归一化', () => {
	it('存在 chip 时丢弃纯空白文本段', () => {
		const segments: ComposerSegment[] = [
			{ id: 't1', kind: 'text', text: '\n' },
			{ id: 'f1', kind: 'file', path: 'src/a.ts' },
			{ id: 't2', kind: 'text', text: '帮我看看' },
		];
		const out = normalizeComposerSegments(segments);
		expect(out.map((s) => s.kind)).toEqual(['file', 'text']);
		expect(out[1]).toMatchObject({ kind: 'text', text: '帮我看看' });
	});

	it('纯文本消息保留空白文本段（不误删用户输入）', () => {
		const segments: ComposerSegment[] = [{ id: 't1', kind: 'text', text: '  ' }];
		expect(normalizeComposerSegments(segments)).toHaveLength(1);
	});

	it('首行文本段去掉前导换行', () => {
		const segments: ComposerSegment[] = [
			{ id: 't1', kind: 'text', text: '\n帮我看看' },
			{ id: 'f1', kind: 'file', path: 'src/a.ts' },
		];
		const out = normalizeComposerSegments(segments);
		expect(out[0]).toMatchObject({ kind: 'text', text: '帮我看看' });
	});

	it('正常消息归一化后保持不变', () => {
		const segments: ComposerSegment[] = [
			{ id: 't1', kind: 'text', text: '先看这里 ' },
			{ id: 'f1', kind: 'file', path: 'src/a.ts' },
			{ id: 't2', kind: 'text', text: ' 再看那里' },
		];
		expect(normalizeComposerSegments(segments)).toEqual(segments);
	});
});

describe('messageParts 空白归一化', () => {
	it('segmentsToParts 不落库纯空白文本段', () => {
		const segments: ComposerSegment[] = [
			{ id: 't1', kind: 'text', text: '\n' },
			{ id: 'f1', kind: 'file', path: 'src/a.ts' },
			{ id: 't2', kind: 'text', text: '帮我看看' },
		];
		const parts = segmentsToParts(segments);
		expect(parts.map((p) => p.kind)).toEqual(['file_ref', 'text']);
	});

	it('partsToSegments 丢弃历史遗留的纯空白文本段（历史气泡回显回归）', () => {
		const parts: UserMessagePart[] = [
			{ kind: 'text', text: '\n' },
			{ kind: 'file_ref', relPath: 'src/views/system', isDir: true },
			{ kind: 'text', text: '资源管理器的右键菜单重命名无效' },
		];
		const segments = partsToSegments(parts);
		expect(segments.map((s) => s.kind)).toEqual(['file', 'text']);
		expect(segments[1]).toMatchObject({ kind: 'text', text: '资源管理器的右键菜单重命名无效' });
	});

	it('deriveContentFromParts 不产生游离换行', () => {
		const parts: UserMessagePart[] = [
			{ kind: 'text', text: '\n' },
			{ kind: 'file_ref', relPath: 'src/views/system', isDir: true },
			{ kind: 'text', text: '资源管理器的右键菜单重命名无效' },
		];
		expect(deriveContentFromParts(parts)).toBe('@src/views/system 资源管理器的右键菜单重命名无效');
	});

	it('segmentsToParts → partsToSegments 往返保持结构', () => {
		const segments: ComposerSegment[] = [
			{ id: 'f1', kind: 'file', path: 'src/a.ts' },
			{ id: 't1', kind: 'text', text: '帮我看看' },
		];
		const back = partsToSegments(segmentsToParts(segments));
		expect(back.map((s) => s.kind)).toEqual(['file', 'text']);
		expect(back[1]).toMatchObject({ kind: 'text', text: '帮我看看' });
	});
});

describe('composerRichDom 回读归一化', () => {
	it('chip 前占位 <br> 不产出纯空白文本段', () => {
		const root = document.createElement('div');
		root.innerHTML =
			'<br>' +
			'<span class="ref-inline-file-chip" contenteditable="false" data-void-rel="src/a.ts" data-seg-id="s1"></span>' +
			'帮我看看';
		const segments = readSegmentsFromRoot(root);
		expect(segments.map((s) => s.kind)).toEqual(['file', 'text']);
		expect(segments[1]).toMatchObject({ kind: 'text', text: '帮我看看' });
	});

	it('无 chip 的多行文本保持换行', () => {
		const root = document.createElement('div');
		root.innerHTML = '第一行<br>第二行';
		const segments = readSegmentsFromRoot(root);
		expect(segments).toHaveLength(1);
		expect(segments[0]).toMatchObject({ kind: 'text', text: '第一行\n第二行' });
	});
});
