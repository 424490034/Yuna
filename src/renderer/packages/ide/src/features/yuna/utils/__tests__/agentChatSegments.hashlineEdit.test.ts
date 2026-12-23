/**
 * agentChatSegments IDE 原生 edit（hashline 补丁形态）修改内容提取测试。
 *
 * 背景：IDE 原生 edit 工具用 input 参数携带 hashline 补丁文本（[path#tag] 段头 +
 * PUT/CUT 操作头 + `+TEXT` 补丁体），渲染层此前只识别 old_string/new_string，
 * 导致修改卡片只剩文件名标题、无修改内容预览。
 * 断言口径：file_edit 卡片的 newStr/additions/deletions 与真实 diff 消费。
 */
import {
	segmentsFromClosedToolRound,
	segmentAssistantContentUnified,
	buildStreamingToolSegments,
	fileEditChangeKey,
	EDIT_RESULT_DIFF_FENCE_OPEN,
	type AssistantSegment,
	type FileEditSegment,
} from '../../../../../../agent-chat/src/utils/agentChatSegments';

describe('agentChatSegments hashline edit 预览提取', () => {
	// 最小 TFunction 替身：键缺失时返回键名，与实现回退一致
	const t = (key: string, vars?: Record<string, unknown>) => {
		let out = key;
		if (vars) {
			for (const [k, v] of Object.entries(vars)) {
				out = out.replaceAll(`{{${k}}}`, String(v));
			}
		}
		return out;
	};

	const fileEdits = (segs: AssistantSegment[]): FileEditSegment[] =>
		segs.filter((s): s is FileEditSegment => s.type === 'file_edit');

	it('hashline 形态 edit 成功轮产出带补丁体预览的 file_edit 卡片', () => {
		const input = [
			'[src/a.ts#A1B2]',
			'PUT 2.=2:',
			'+const x = 1;',
			'+const y = 2;',
		].join('\n');
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			'Updated src/a.ts (2 lines, 25 chars)',
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/a.ts');
		expect(edits[0]!.additions).toBe(2);
		expect(edits[0]!.newStr).toContain('const x = 1;');
	});

	it('hashline 形态 edit 优先消费回执内真实 unified diff', () => {
		const input = '[src/a.ts#A1B2]\nPUT 2.=2:\n+new line';
		const realDiff = [
			'diff --git a/src/a.ts b/src/a.ts',
			'--- a/src/a.ts',
			'+++ b/src/a.ts',
			'@@ -1,2 +1,3 @@',
			' old line',
			'+new line',
		].join('\n');
		const result = [
			'Updated src/a.ts (1 line, 9 chars)',
			`${EDIT_RESULT_DIFF_FENCE_OPEN}`,
			realDiff,
			'```',
		].join('\n');
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			result,
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.diff).toBe(realDiff);
		expect(edits[0]!.additions).toBe(1);
		expect(edits[0]!.deletions).toBe(0);
	});

	it('hashline CUT 操作计入删除统计', () => {
		const input = '[src/a.ts#A1B2]\nCUT 3.=5';
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			'Updated src/a.ts (3 lines removed)',
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.deletions).toBe(3);
	});

	it('块操作 CUT N* 按删 1 行近似计入（真实 diff 存在时被覆盖）', () => {
		const input = '[src/a.ts#A1B2]\nCUT 4*';
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			'Updated src/a.ts (block removed)',
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.deletions).toBe(1);
	});

	it('截断的 diff 围栏（无闭合）弃用回退 hashline 补丁体预览', () => {
		const input = '[src/a.ts#A1B2]\nPUT 2.=2:\n+patch body';
		const truncatedResult = [
			'Updated src/a.ts (1 line)',
			`${EDIT_RESULT_DIFF_FENCE_OPEN}`,
			'diff --git a/src/a.ts b/src/a.ts',
			'--- a/src/a.ts',
			// 故意缺失闭合 ``` 与完整 hunk：历史回放 3000 字符截断形态
		].join('\n');
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			truncatedResult,
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.diff).toBeUndefined();
		expect(edits[0]!.newStr).toContain('patch body');
	});

	it('字面 +- / ++ 开头正文剥一层前缀还原', () => {
		const input = '[src/list.md#B2C3]\nPUT >2:\n+- item one\n++ bold';
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			'Updated src/list.md (2 lines)',
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.newStr).toBe('- item one\n+ bold');
	});

	it('流式期 partialJson 中的 input 载荷同样产出补丁体预览', () => {
		const partialJson = JSON.stringify({
			input: '[src/stream.ts#C3D4]\nPUT 1.=1:\n+partial body',
		});
		const segs = buildStreamingToolSegments(
			{ name: 'edit', partialJson, index: 1 },
			{ t }
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.isStreaming).toBe(true);
		expect(edits[0]!.newStr).toContain('partial body');
	});

	it('结构化 assistant 消息中的 edit part 走文件修改卡而非通用工具卡', () => {
		const payload = JSON.stringify({
			_asyncAssistant: 1,
			v: 1,
			parts: [
				{
					type: 'tool',
					toolUseId: 'tc-1',
					name: 'edit',
					args: { input: '[src/s.md#E5F6]\nPUT >2:\n+- task item' },
					result: 'Updated src/s.md (1 line)',
					success: true,
				},
			],
		});
		const segs = segmentAssistantContentUnified(payload, { t });
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/s.md');
		expect(edits[0]!.newStr).toBe('- task item');
	});

	it('真实 diff 参与 changeKey（撤销判定键值稳定）', () => {
		const base = { path: 'src/a.ts', oldStr: 'old text', newStr: 'new text', isNew: false };
		const withDiff = fileEditChangeKey({ ...base, diff: 'diff --git a/src/a.ts b/src/a.ts\n+x' });
		const withoutDiff = fileEditChangeKey({ ...base });
		expect(withDiff).not.toBeNull();
		expect(withoutDiff).not.toBeNull();
		expect(withDiff).not.toBe(withoutDiff);
	});
});
