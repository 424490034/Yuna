/**
 * magicEditToolRuntime 测试 —— 真实临时文件、多文件、原子回滚、审批与 worker 回退。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { guardBracketBalance } from '../../editSyntaxGuardCore';
import { MAGIC_MAX_TURNS } from '../magicApplyCore';
import { runMagicEditPayload } from '../magicEditToolRuntime';
import type { MagicCompleter } from '../magicTypes';

/** 示例源码 */
const SOURCE = [
	'function total(items: number[]) {',
	'\tlet sum = 0;',
	'\tfor (const item of items) {',
	'\t\tsum += item;',
	'\t}',
	'\treturn sum;',
	'}',
	'',
].join('\n');

/** 创建临时工作区 */
async function makeWorkspace(): Promise<string> {
	return fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-magic-edit-'));
}

/** 构造 replace 调用 */
function replaceReply(oldString: string, newString: string): string {
	return JSON.stringify({ name: 'replace', arguments: { old_string: oldString, new_string: newString } });
}

/** 从请求中读取目标文件路径 */
function requestPath(request: string): string {
	return /File `([^`]+)`/.exec(request)?.[1] ?? '';
}

/** 单文件替换：首次回复 replace，看到工具结果后回复 DONE */
function singleReplaceCompleter(oldString: string, newString: string): { complete: MagicCompleter; requests: string[] } {
	const requests: string[] = [];
	const complete: MagicCompleter = async (request) => {
		requests.push(request);
		return { text: request.includes('<tool_results>') ? 'DONE' : replaceReply(oldString, newString), truncated: false };
	};
	return { complete, requests };
}

/** 按文件返回不同替换 */
function perFileCompleter(edits: Record<string, { old: string; next: string }>): MagicCompleter {
	return async (request) => {
		if (request.includes('<tool_results>')) {
			return { text: 'DONE', truncated: false };
		}
		const edit = edits[requestPath(request)];
		if (edit === undefined) {
			return { text: 'CANNOT: no such file', truncated: false };
		}
		return { text: replaceReply(edit.old, edit.next), truncated: false };
	};
}

/** 顺序回复完成器 */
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

describe('runMagicEditPayload 单文件', () => {
	it('真实文件应用草稿并返回 diff', async () => {
		const workspace = await makeWorkspace();
		const file = path.join(workspace, 'sample.ts');
		await fsp.writeFile(file, SOURCE, 'utf8');
		const { complete } = singleReplaceCompleter('\treturn sum;', '\treturn sum + 1;');

		const result = await runMagicEditPayload('# sample.ts\n- Make total return sum + 1.', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
		});

		expect(result.isError).toBeFalsy();
		expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
		expect(result.details.diff).toContain('return sum + 1;');
		expect(result.details.perFileResults).toHaveLength(1);
	});

	it('多文件独立应用互不影响', async () => {
		const workspace = await makeWorkspace();
		const first = path.join(workspace, 'first.ts');
		const second = path.join(workspace, 'second.ts');
		await fsp.writeFile(first, SOURCE, 'utf8');
		await fsp.writeFile(second, 'export const limit = 1;\n', 'utf8');
		const complete = perFileCompleter({
			'first.ts': { old: '\tlet sum = 0;', next: '\tlet sum = 1;' },
			'second.ts': { old: '1', next: '2' },
		});

		const result = await runMagicEditPayload(
			'# first.ts\n- Start the sum at 1.\n# second.ts\n- Raise the limit to 2.',
			{ workspaceRoot: workspace, complete, modelName: 'test-model' },
		);

		expect(await fsp.readFile(first, 'utf8')).toBe(SOURCE.replace('let sum = 0;', 'let sum = 1;'));
		expect(await fsp.readFile(second, 'utf8')).toBe('export const limit = 2;\n');
		expect(result.details.perFileResults.map((entry) => entry.path).sort()).toEqual(['first.ts', 'second.ts']);
	});

	it('单文件失败只记录该文件，成功文件继续', async () => {
		const workspace = await makeWorkspace();
		const first = path.join(workspace, 'first.ts');
		const second = path.join(workspace, 'second.ts');
		await fsp.writeFile(first, SOURCE, 'utf8');
		await fsp.writeFile(second, 'export const limit = 1;\n', 'utf8');
		const complete: MagicCompleter = async (request) =>
			requestPath(request) === 'second.ts'
				? { text: 'CANNOT: there is no `drain` function here', truncated: false }
				: { text: request.includes('<tool_results>') ? 'DONE' : replaceReply('\tlet sum = 0;', '\tlet sum = 1;'), truncated: false };

		const result = await runMagicEditPayload(
			'# first.ts\n- Start the sum at 1.\n# second.ts\n- Remove `drain`.',
			{ workspaceRoot: workspace, complete, modelName: 'test-model' },
		);

		expect(await fsp.readFile(first, 'utf8')).toBe(SOURCE.replace('let sum = 0;', 'let sum = 1;'));
		expect(await fsp.readFile(second, 'utf8')).toBe('export const limit = 1;\n');
		expect(result.isError).toBeFalsy();
		const text = result.content.map((part) => part.text).join('\n');
		expect(text).toContain('[second.ts] not applied');
		expect(result.details.perFileResults.map((entry) => [entry.path, entry.isError === true])).toEqual([
			['first.ts', false],
			['second.ts', true],
		]);
	});

	it('12 轮后仍失败时文件保持原样', async () => {
		const workspace = await makeWorkspace();
		const file = path.join(workspace, 'sample.ts');
		await fsp.writeFile(file, SOURCE, 'utf8');
		const failing = replaceReply('no such text', 'x');
		const { complete, requests } = sequenceCompleter(Array.from({ length: MAGIC_MAX_TURNS }, () => failing));

		const result = await runMagicEditPayload('# sample.ts\n- Change the sum.', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
		});

		expect(requests).toHaveLength(MAGIC_MAX_TURNS);
		expect(result.isError).toBe(true);
		expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE);
		expect(result.content.map((part) => part.text).join('\n')).toContain('the file is unchanged');
	});

	it('逐文件审批拒绝时不写该文件', async () => {
		const workspace = await makeWorkspace();
		const first = path.join(workspace, 'first.ts');
		const second = path.join(workspace, 'second.ts');
		await fsp.writeFile(first, SOURCE, 'utf8');
		await fsp.writeFile(second, 'export const limit = 1;\n', 'utf8');
		const complete = perFileCompleter({
			'first.ts': { old: '\tlet sum = 0;', next: '\tlet sum = 1;' },
			'second.ts': { old: '1', next: '2' },
		});

		const result = await runMagicEditPayload('# first.ts\n- Start at 1.\n# second.ts\n- Start at 1.', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
			approve: async (section) => section.path === 'first.ts',
		});

		expect(await fsp.readFile(first, 'utf8')).toBe(SOURCE.replace('let sum = 0;', 'let sum = 1;'));
		expect(await fsp.readFile(second, 'utf8')).toBe('export const limit = 1;\n');
		expect(result.content.map((part) => part.text).join('\n')).toContain('用户未批准');
	});
});

describe('runMagicEditPayload worker 原生链路', () => {
	it('worker 版本可信时使用原生 magic', async () => {
		const workspace = await makeWorkspace();
		const file = path.join(workspace, 'sample.ts');
		await fsp.writeFile(file, SOURCE, 'utf8');
		const complete: MagicCompleter = async () => ({ text: 'DONE', truncated: false });
		const after = SOURCE.replace('return sum;', 'return sum + 1;');
		const runNative = async (input: string): Promise<unknown> => {
			expect(input).toContain('# sample.ts');
			await fsp.writeFile(file, after, 'utf8');
			return {
				content: [{ type: 'text', text: 'Updated sample.ts.' }],
				details: { diff: '+return sum + 1;', perFileResults: [{ path: 'sample.ts', diff: 'return sum + 1;' }] },
			};
		};

		const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
			worker: { engineVersion: '19.1.0', runNative },
		});

		expect(result.details.runtime?.mode).toBe('native');
		expect(await fsp.readFile(file, 'utf8')).toBe(after);
	});

	it('worker 版本不可信时回退本地草稿', async () => {
		const workspace = await makeWorkspace();
		const file = path.join(workspace, 'sample.ts');
		await fsp.writeFile(file, SOURCE, 'utf8');
		const { complete } = singleReplaceCompleter('\treturn sum;', '\treturn sum + 1;');
		let nativeCalls = 0;

		const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
			worker: {
				engineVersion: '18.20.2',
				runNative: async () => {
					nativeCalls += 1;
					throw new Error('不应调用原生入口');
				},
			},
		});

		expect(nativeCalls).toBe(0);
		expect(result.details.runtime?.mode).toBe('local');
		expect(result.content.map((part) => part.text).join('\n')).toContain('[magic]');
		expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
	});

	it('原生失败时回退本地并记录原因', async () => {
		const workspace = await makeWorkspace();
		const file = path.join(workspace, 'sample.ts');
		await fsp.writeFile(file, SOURCE, 'utf8');
		const { complete, requests } = singleReplaceCompleter('\treturn sum;', '\treturn sum + 1;');

		const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
			worker: {
				engineVersion: '19.1.0',
				runNative: async () => {
					throw new Error('`edit.mode: magic` needs a model');
				},
			},
		});

		expect(requests.length).toBeGreaterThan(0);
		expect(result.details.runtime?.mode).toBe('native');
		expect(result.details.runtime?.fallbacks?.[0]).toContain('needs a model');
		expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE.replace('return sum;', 'return sum + 1;'));
	});
});

describe('runMagicEditPayload 边界', () => {
	it('模型回复期间文件被外部修改时拒绝应用', async () => {
		const workspace = await makeWorkspace();
		const file = path.join(workspace, 'sample.ts');
		await fsp.writeFile(file, SOURCE, 'utf8');
		const changed = SOURCE.replace('let sum = 0;', 'let sum = 10;');
		const { complete } = sequenceCompleter([
			replaceReply('\treturn sum;', '\treturn sum + 1;'),
			'DONE',
		]);
		const wrapped: MagicCompleter = async (request, maxTokens, signal) => {
			const reply = await complete(request, maxTokens, signal);
			if (reply.text === 'DONE') {
				fs.writeFileSync(file, changed, 'utf8');
			}
			return reply;
		};

		const result = await runMagicEditPayload('# sample.ts\n- Return sum + 1.', {
			workspaceRoot: workspace,
			complete: wrapped,
			modelName: 'test-model',
		});

		expect(result.isError).toBe(true);
		expect(await fsp.readFile(file, 'utf8')).toBe(changed);
		expect(result.content.map((part) => part.text).join('\n')).toContain('changed while the model was answering');
	});

	it('改后语法不合法时回到模型修复后再提交', async () => {
		const workspace = await makeWorkspace();
		const file = path.join(workspace, 'sample.js');
		await fsp.writeFile(file, SOURCE, 'utf8');
		const { complete, requests } = sequenceCompleter([
			replaceReply('\tfor (const item of items) {\n\t\tsum += item;\n\t}\n', ''),
			'DONE',
		]);

		const result = await runMagicEditPayload('# sample.js\n- Remove the loop.', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
			parses: async (code) => guardBracketBalance(code).ok,
		});

		expect(requests.some((request) => request.includes('no longer parses'))).toBe(true);
		expect(result.isError).toBe(true);
		expect(await fsp.readFile(file, 'utf8')).toBe(SOURCE);
	});

	it('拒绝越界路径、远程 URL 与二进制文件', async () => {
		const workspace = await makeWorkspace();
		const { complete } = singleReplaceCompleter('a', 'b');
		const outside = await runMagicEditPayload('# ../outside-magic.ts\n- x', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
		});
		expect(outside.isError).toBe(true);
		expect(outside.content.map((part) => part.text).join('\n')).toContain('outside the workspace');

		const remote = await runMagicEditPayload('# xd://device/file.ts\n- x', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
		});
		expect(remote.isError).toBe(true);
		expect(remote.content.map((part) => part.text).join('\n')).toContain('not a local file');

		const binary = path.join(workspace, 'blob.ts');
		await fsp.writeFile(binary, 'a\0b', 'utf8');
		const result = await runMagicEditPayload('# blob.ts\n- x', {
			workspaceRoot: workspace,
			complete,
			modelName: 'test-model',
		});
		expect(result.isError).toBe(true);
		expect(result.content.map((part) => part.text).join('\n')).toContain('is binary');
	});
});
