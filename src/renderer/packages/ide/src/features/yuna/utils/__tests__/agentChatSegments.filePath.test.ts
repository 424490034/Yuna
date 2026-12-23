/**
 * agentChatSegments 文件工具路径提取行为测试。
 *
 * 背景：IDE 自建文件工具（write_file/edit_file/read_file/list_dir）的路径参数名为 relPath，
 * 渲染层路径白名单此前缺失该键，导致文件修改卡片显示「未知路径」、活动行丢失路径。
 * 断言口径：消费者视角——file_edit 卡片 path 与活动行文案中可见的路径。
 */
import {
	buildStreamingToolSegments,
	EDIT_RESULT_DIFF_FENCE_OPEN,
	segmentsFromClosedToolRound,
	type AssistantSegment,
	type FileEditSegment,
} from '../../../../../../agent-chat/src/utils/agentChatSegments';

describe('agentChatSegments 文件工具路径提取', () => {
	// 最小 TFunction 替身：只展开本测试涉及的文案键（键缺失时返回键名，与实现回退一致）
	const t = (key: string, vars?: Record<string, unknown>) => {
		const dict: Record<string, string> = {
			'agent.activity.read': '已读取 {{path}}',
			'agent.activity.readAtLine': '已读取 {{path}} 第 {{line}} 行',
			'agent.activity.wrote': '已写入 {{path}}',
			'agent.activity.edited': '已编辑 {{path}}',
			'agent.activity.listed': '已列出 {{path}}',
		};
		let out = dict[key] ?? key;
		if (vars) {
			for (const [k, v] of Object.entries(vars)) {
				out = out.replaceAll(`{{${k}}}`, String(v));
			}
		}
		return out;
	};

	const fileEdits = (segs: AssistantSegment[]): FileEditSegment[] =>
		segs.filter((s): s is FileEditSegment => s.type === 'file_edit');

	it('write_file（relPath 参数）成功轮产出带路径的 file_edit 卡片', () => {
		const segs = segmentsFromClosedToolRound(
			'write_file',
			JSON.stringify({ relPath: 'src/utils/index.ts', content: 'a\nb\nc' }),
			'ok: created src/utils/index.ts (3 lines, 5 chars)',
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/utils/index.ts');
		expect(edits[0]!.isNew).toBe(true);
	});

	it('edit_file（relPath 参数）成功轮卡片路径与增删统计正确', () => {
		const segs = segmentsFromClosedToolRound(
			'edit_file',
			JSON.stringify({ relPath: 'src/a.ts', old_string: 'x\ny', new_string: 'x2\ny2\nz' }),
			'ok: edited src/a.ts',
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/a.ts');
		expect(edits[0]!.additions).toBe(3);
		expect(edits[0]!.deletions).toBe(2);
	});

	it('read_file（relPath 参数）活动行文案携带路径', () => {
		const segs = segmentsFromClosedToolRound(
			'read_file',
			JSON.stringify({ relPath: 'docs/guide.md' }),
			'   1|hello',
			true,
			t
		);
		const activity = segs.find((s) => s.type === 'activity');
		const text = activity && 'text' in activity ? activity.text : '';
		expect(text).toContain('已读取');
		expect(text).toContain('docs/guide.md');
	});

	it('read_file 冒号编号结果生成可跳转行范围', () => {
		const segs = segmentsFromClosedToolRound(
			'read_file',
			JSON.stringify({ relPath: 'docs/guide.md' }),
			'[docs/guide.md#A1B2]\n1:# 标题\n2:正文',
			true,
			t
		);
		const activity = segs.find((s) => s.type === 'activity');
		if (activity?.type !== 'activity') {
			throw new Error('missing activity');
		}
		expect(activity.agentReadLink).toEqual({
			path: 'docs/guide.md',
			startLine: 1,
			endLine: 2,
		});
	});

	it('list_dir（relPath 参数）活动行文案携带目录', () => {
		const segs = segmentsFromClosedToolRound(
			'list_dir',
			JSON.stringify({ relPath: 'src/components' }),
			'a.ts\nb.ts',
			true,
			t
		);
		const activity = segs.find((s) => s.type === 'activity');
		const text = activity && 'text' in activity ? activity.text : '';
		expect(text).toContain('已列出');
		expect(text).toContain('src/components');
	});

	it('edit（input hashline 形态）成功轮从 input 首行快照头提取路径', () => {
		const input = '[src/legacy.ts#A1B2]\nPUT 1.=2:\n+new line';
		const segs = segmentsFromClosedToolRound('edit', JSON.stringify({ input }), 'ok', true, t);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/legacy.ts');
	});

	it('write（path 参数）成功轮卡片路径正确（参数名兼容回归）', () => {
		const segs = segmentsFromClosedToolRound(
			'write',
			JSON.stringify({ path: 'notes/today.md', content: 'hi' }),
			'ok',
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('notes/today.md');
	});

	/** 构造带真实 diff 围栏的 edit 成功回执 */
	const editResultWithDiff = (path: string): string =>
		[
			`Updated ${path}`,
			EDIT_RESULT_DIFF_FENCE_OPEN,
			`diff --git a/${path} b/${path}`,
			`--- a/${path}`,
			`+++ b/${path}`,
			'@@ -1 +1 @@',
			'-old',
			'+new',
			'```',
		].join('\n');

	it('edit sloppy（@@:open 形态）成功轮卡片路径正确', () => {
		const input = '@@:open src/sloppy.ts\n@@:find\nold\n@@:rep\nnew';
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			editResultWithDiff('src/sloppy.ts'),
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/sloppy.ts');
	});

	it('edit apply_patch 形态成功轮卡片路径正确', () => {
		const input = '*** Begin Patch\n*** Update File: src/patched.ts\n@@\n-old\n+new\n*** End Patch';
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			editResultWithDiff('src/patched.ts'),
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/patched.ts');
	});

	it('edit magic 形态成功轮卡片路径正确', () => {
		const input = '# src/magic.ts\n- Rename variable';
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			editResultWithDiff('src/magic.ts'),
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/magic.ts');
	});

	it('edit input 无文件头时从真实 diff 回执兜底提取路径', () => {
		const input = '@@:find\nold\n@@:rep\nnew';
		const segs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input }),
			editResultWithDiff('src/fallback.ts'),
			true,
			t
		);
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/fallback.ts');
	});

	it('edit 回执 diff 兜底兼容 Git 引号路径与删除 /dev/null', () => {
		const quotedResult = [
			'Updated file',
			EDIT_RESULT_DIFF_FENCE_OPEN,
			'diff --git "a/src/old name.ts" "b/src/old name.ts"',
			'--- "a/src/old name.ts"',
			'+++ "b/src/old name.ts"',
			'@@ -1 +1 @@',
			'-old',
			'+new',
			'```',
		].join('\n');
		const quotedSegs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input: '@@:find\nold\n@@:rep\nnew' }),
			quotedResult,
			true,
			t
		);
		expect(fileEdits(quotedSegs)[0]!.path).toBe('src/old name.ts');

		const deletedResult = [
			'Deleted src/gone.ts',
			EDIT_RESULT_DIFF_FENCE_OPEN,
			'diff --git a/src/gone.ts b/src/gone.ts',
			'--- a/src/gone.ts',
			'+++ /dev/null',
			'@@ -1 +0,0 @@',
			'-gone',
			'```',
		].join('\n');
		const deletedSegs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input: '@@:find\ngone\n@@:rep\n' }),
			deletedResult,
			true,
			t
		);
		expect(fileEdits(deletedSegs)[0]!.path).toBe('src/gone.ts');

		const quotedDeletedResult = [
			'Deleted file',
			EDIT_RESULT_DIFF_FENCE_OPEN,
			'diff --git "a/src/old name.ts" "b/src/old name.ts"',
			'--- "a/src/old name.ts"',
			'+++ /dev/null',
			'@@ -1 +0,0 @@',
			'-gone',
			'```',
		].join('\n');
		const quotedDeletedSegs = segmentsFromClosedToolRound(
			'edit',
			JSON.stringify({ input: '@@:find\ngone\n@@:rep\n' }),
			quotedDeletedResult,
			true,
			t
		);
		expect(fileEdits(quotedDeletedSegs)[0]!.path).toBe('src/old name.ts');
	});

	it('流式 edit sloppy 输入：文件卡路径随首行文件头实时解析', () => {
		const segs = buildStreamingToolSegments({
			name: 'edit',
			index: 0,
			partialJson: JSON.stringify({ input: '@@:open src/stream.ts\n@@:find\nold\n@@:rep\nnew' }),
		});
		const edits = fileEdits(segs);
		expect(edits).toHaveLength(1);
		expect(edits[0]!.path).toBe('src/stream.ts');
	});
});
