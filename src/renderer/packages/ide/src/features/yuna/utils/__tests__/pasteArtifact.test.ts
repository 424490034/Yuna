// 粘贴附件（VS Code 风格虚拟粘贴附件）单元测试：
// 阈值分流（字符数 × 行数双条件）、命名去重、segment/part 映射与 wire 往返。
import {
	createPastedTextArtifact,
	PASTED_TEXT_ARTIFACT_DEFAULT_MIN_LENGTH,
	PASTED_TEXT_ARTIFACT_MIN_LINES,
	pasteAttachmentWire,
	segmentsToWireText,
	type ComposerSegment,
} from '../../../../../../agent-chat/src/utils/composerSegments';
import {
	deriveContentFromParts,
	partsToSegments,
	segmentsToParts,
} from '../../../../../../agent-chat/src/utils/messageParts';

const hugeDoc = Array.from(
	{ length: PASTED_TEXT_ARTIFACT_MIN_LINES + 5 },
	(_, i) => `line ${i} ${'x'.repeat(1000)}`
).join('\n');
const hugeSingleLine = 'x'.repeat(PASTED_TEXT_ARTIFACT_DEFAULT_MIN_LENGTH + 100);

describe('createPastedTextArtifact', () => {
	it('双条件同时满足才转附件：大文本多行命中', () => {
		const artifact = createPastedTextArtifact(hugeDoc, []);
		expect(artifact).toBeDefined();
		expect(artifact!.name).toBe('Pasted text #1');
		expect(artifact!.text).toBe(hugeDoc);
		expect(artifact!.lines).toBe(PASTED_TEXT_ARTIFACT_MIN_LINES + 5);
		expect(artifact!.text.length).toBeGreaterThanOrEqual(PASTED_TEXT_ARTIFACT_DEFAULT_MIN_LENGTH);
	});

	it('超长单行（URL/堆栈帧类）保留内联，不转附件', () => {
		expect(createPastedTextArtifact(hugeSingleLine, [])).toBeUndefined();
	});

	it('多行但字符数低于阈值不转附件', () => {
		const doc = Array.from({ length: PASTED_TEXT_ARTIFACT_MIN_LINES + 1 }, (_, i) => `l${i}`).join('\n');
		expect(doc.length).toBeLessThan(PASTED_TEXT_ARTIFACT_DEFAULT_MIN_LENGTH);
		expect(createPastedTextArtifact(doc, [])).toBeUndefined();
	});

	it('命名去重：与已有粘贴附件名冲突时递增序号', () => {
		const a = createPastedTextArtifact(hugeDoc, []);
		expect(a!.name).toBe('Pasted text #1');
		const b = createPastedTextArtifact(hugeDoc, [a!.name]);
		expect(b!.name).toBe('Pasted text #2');
	});

	it('自定义命名文案（i18n 形态）', () => {
		const artifact = createPastedTextArtifact(hugeDoc, [], {
			nameFn: (index) => `粘贴文本 #${index}`,
		});
		expect(artifact!.name).toBe('粘贴文本 #1');
	});
});

describe('paste segment wire 映射', () => {
	const segments: ComposerSegment[] = [
		{ id: 't1', kind: 'text', text: '看看这个 ' },
		{ id: 'p1', kind: 'paste', name: 'Pasted text #1', text: hugeDoc, lines: 16 },
		{ id: 't2', kind: 'text', text: ' 再解释下' },
	];

	it('wire 写出 #attachment:<name> 并在与正文之间补分隔空格', () => {
		expect(segmentsToWireText(segments)).toBe(
			`看看这个 ${pasteAttachmentWire('Pasted text #1')} 再解释下`
		);
	});

	it('segmentsToParts / partsToSegments 往返保留全文', () => {
		const parts = segmentsToParts(segments);
		expect(parts).toEqual([
			{ kind: 'text', text: '看看这个 ' },
			{ kind: 'paste_ref', name: 'Pasted text #1', text: hugeDoc, lines: 16 },
			{ kind: 'text', text: ' 再解释下' },
		]);
		const roundTrip = partsToSegments(parts);
		expect(roundTrip[1]).toMatchObject({ kind: 'paste', name: 'Pasted text #1', text: hugeDoc, lines: 16 });
	});

	it('deriveContentFromParts 与 segmentsToWireText 同口径', () => {
		const parts = segmentsToParts(segments);
		expect(deriveContentFromParts(parts)).toBe(segmentsToWireText(segments));
	});

	it('纯粘贴草稿不判空（wire token 计入有效内容）', () => {
		expect(segmentsToWireText([{ id: 'p', kind: 'paste', name: 'Pasted text #1', text: hugeDoc, lines: 16 }]).trim().length).toBeGreaterThan(0);
	});
});
