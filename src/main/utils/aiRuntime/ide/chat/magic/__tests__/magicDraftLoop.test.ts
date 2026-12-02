/**
 * magicDraftLoop 测试 —— 12 轮草稿工具循环、重复 replace 拒绝、语法诊断与 DONE 提交。
 */
import { applyDescribedChange, MAGIC_MAX_TURNS } from '../magicApplyCore';
import { applyMagicReplace, readMagicDraftLines, searchMagicDraft } from '../magicDraftCore';
import type { MagicCompleter } from '../magicTypes';

/** 由回复序列驱动完成器 */
function sequenceCompleter(replies: string[]): { complete: MagicCompleter; requests: string[] } {
	const requests: string[] = [];
	const pending = [...replies];
	const complete: MagicCompleter = async (request) => {
		requests.push(request);
		const reply = pending.shift();
		if (reply === undefined) {
			throw new Error('模型回复序列已耗尽');
		}
		return { text: reply, truncated: false };
	};
	return { complete, requests };
}

/** 构造一次 replace 调用 */
function replaceCall(oldString: string, newString: string): string {
	return JSON.stringify({ name: 'replace', arguments: { old_string: oldString, new_string: newString } });
}

describe('magicDraftCore', () => {
	it('唯一 replace 成功，多匹配与重复文本给出拒绝原因', () => {
		const ok = applyMagicReplace('a\nb\nc', { old_string: 'b', new_string: 'B' });
		expect('content' in ok && ok.content).toBe('a\nB\nc');
		const multiple = applyMagicReplace('a\na', { old_string: 'a', new_string: 'b' });
		expect('error' in multiple && multiple.error).toContain('matches more than once');
		const same = applyMagicReplace('a', { old_string: 'a', new_string: 'a' });
		expect('error' in same && same.error).toContain('identical');
		const wipe = applyMagicReplace('a', { old_string: 'a', new_string: '' });
		expect('error' in wipe && wipe.error).toContain('whole draft');
	});

	it('read 返回编号行，search 返回字面命中', () => {
		const read = readMagicDraftLines('one\ntwo\nthree', { start_line: 2, end_line: 3 });
		expect('text' in read && read.text).toContain('2│two');
		expect('text' in read && read.text).toContain('3│three');
		const search = searchMagicDraft('one\ntwo\nthree', { query: 'tw' });
		expect('text' in search && search.text).toContain('2│two');
	});
});

describe('applyDescribedChange 草稿循环', () => {
	it('先 replace 再 DONE，一次性提交完整草稿', async () => {
		const { complete, requests } = sequenceCompleter([
			replaceCall('return sum;', 'return sum + 1;'),
			'DONE',
		]);
		let committed: { old: string; next: string } | undefined;
		const outcome = await applyDescribedChange({
			path: 'a.ts',
			change: 'return sum + 1',
			content: 'function f() {\n\treturn sum;\n}\n',
			views: [{ text: '1\tfunction f() {\n2\t\treturn sum;\n3\t}\n', partial: false }],
			deps: {
				complete,
				parses: async () => true,
				apply: async (edit) => {
					committed = { old: edit.old_string, next: edit.new_string };
					return { diff: 'diff' };
				},
			},
		});
		expect(requests).toHaveLength(2);
		expect(committed?.next).toBe('function f() {\n\treturn sum + 1;\n}\n');
		expect(outcome.diff).toBe('diff');
	});

	it('重复的相同 replace 被拒绝，只应用一次', async () => {
		const once = replaceCall('let a = 1;', 'let a = 2;');
		const { complete, requests } = sequenceCompleter([once, once, 'DONE']);
		let committed = '';
		await applyDescribedChange({
			path: 'a.ts',
			change: 'raise a',
			content: 'let a = 1;\n',
			views: [{ text: '1\tlet a = 1;', partial: false }],
			deps: {
				complete,
				parses: async () => true,
				apply: async (edit) => {
					committed = edit.new_string;
					return { diff: 'diff' };
				},
			},
		});
		expect(requests).toHaveLength(3);
		expect(requests[2]).toContain('already applied');
		expect(committed).toBe('let a = 2;\n');
	});

	it('轮次耗尽时抛出错误且不提交', async () => {
		const failing = replaceCall('missing', 'x');
		const { complete, requests } = sequenceCompleter(Array.from({ length: MAGIC_MAX_TURNS }, () => failing));
		let applied = false;
		await expect(
			applyDescribedChange({
				path: 'a.ts',
				change: 'change',
				content: 'let a = 1;\n',
				views: [{ text: '1\tlet a = 1;', partial: false }],
				deps: {
					complete,
					parses: async () => true,
					apply: async () => {
						applied = true;
						return { diff: '' };
					},
				},
			}),
		).rejects.toThrow(/did not finish/);
		expect(requests).toHaveLength(MAGIC_MAX_TURNS);
		expect(applied).toBe(false);
	});

	it('DONE 时语法回归先反馈修复，再提交', async () => {
		const broken = replaceCall('let a = 1;', 'let a = (2;');
		const fixed = replaceCall('let a = (2;', 'let a = 2;');
		const { complete, requests } = sequenceCompleter([broken, 'DONE', fixed, 'DONE']);
		let committed = '';
		await applyDescribedChange({
			path: 'a.ts',
			change: 'raise a',
			content: 'let a = 1;\n',
			views: [{ text: '1\tlet a = 1;', partial: false }],
			deps: {
				complete,
				parses: async (code) => (code.match(/\(/g) ?? []).length === (code.match(/\)/g) ?? []).length,
				apply: async (edit) => {
					committed = edit.new_string;
					return { diff: 'diff' };
				},
			},
		});
		expect(requests.some((request) => request.includes('no longer parses'))).toBe(true);
		expect(committed).toBe('let a = 2;\n');
	});

	it('CANNOT 直接放弃并保持文件不变', async () => {
		const { complete } = sequenceCompleter(['CANNOT: no such function']);
		let applied = false;
		await expect(
			applyDescribedChange({
				path: 'a.ts',
				change: 'remove drain',
				content: 'let a = 1;\n',
				views: [{ text: '1\tlet a = 1;', partial: false }],
				deps: {
					complete,
					parses: async () => true,
					apply: async () => {
						applied = true;
						return { diff: '' };
					},
				},
			}),
		).rejects.toThrow('no such function');
		expect(applied).toBe(false);
	});
});
