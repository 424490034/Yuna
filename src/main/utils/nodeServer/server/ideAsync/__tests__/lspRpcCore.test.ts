/**
 * @jest-environment node
 */
// info 被测模块经 LspLanguageService 间接加载协议包运行时常量，jsdom 下解析失败
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LspLanguageService, LspQueryInput } from '../../../../aiRuntime/ide/lsp/lspLanguageService';
import { runGenericLspAction } from '../lspRpcCore';

/** 记录调用的服务替身 */
class FakeService {
	/** 文档同步调用记录 */
	readonly docCalls: Array<{ op: string; absRoot: string; filePath: string }> = [];
	/** 查询调用记录 */
	readonly queries: LspQueryInput[] = [];
	/** 查询固定返回 */
	queryResult: unknown = null;
	/** 诊断固定返回 */
	diagnostics: unknown[] = [];
	/** 未报告服务器 */
	unreported: string[] = [];
	/** 未变化服务器 */
	unchanged: string[] = [];
	/** 失败服务器 */
	failed: string[] = [];
	/** 索引进度描述（缺省无进度） */
	indexing?: string;

	/** 取索引进度描述 */
	describeDocumentProgress(): string | undefined {
		return this.indexing;
	}

	/** 记录并返回是否被接管 */
	private record(op: string, absRoot: string, filePath: string): boolean {
		this.docCalls.push({ op, absRoot, filePath });
		return true;
	}

	/** 打开文档 */
	async openDocument(absRoot: string, filePath: string): Promise<boolean> {
		return this.record('docOpen', absRoot, filePath);
	}

	/** 变更文档 */
	async changeDocument(absRoot: string, filePath: string): Promise<boolean> {
		return this.record('docChange', absRoot, filePath);
	}

	/** 关闭文档 */
	async closeDocument(absRoot: string, filePath: string): Promise<boolean> {
		return this.record('docClose', absRoot, filePath);
	}

	/** 取诊断 */
	getDiagnostics(): unknown[] {
		return this.diagnostics;
	}

	/** 拉取诊断（替身直接回缓存） */
	async pullDiagnostics(): Promise<{
		diagnostics: unknown[];
		unreported: string[];
		unchanged: string[];
		failed: string[];
	}> {
		return {
			diagnostics: this.diagnostics,
			unreported: this.unreported,
			unchanged: this.unchanged,
			failed: this.failed,
		};
	}

	/** 执行查询 */
	async query(input: LspQueryInput): Promise<unknown> {
		this.queries.push(input);
		return this.queryResult;
	}

	/** 热重载记录 */
	readonly reloads: string[] = [];

	/** 热重载单服务器 */
	async reloadServer(_workspaceRoot: string, serverId: string) {
		this.reloads.push(serverId);
		return { serverId, action: 'reloaded' as const };
	}
}

/** 以替身调用被测函数 */
function run(payload: Record<string, unknown>, service: FakeService, absRoot = path.resolve('/ws')) {
	return runGenericLspAction(payload, absRoot, service as unknown as LspLanguageService);
}

describe('runGenericLspAction 入参校验', () => {
	it('缺 op 或 relPath 返回 invalid-lsp-payload', async () => {
		const service = new FakeService();
		await expect(run({ relPath: 'a.py' }, service)).resolves.toEqual({ ok: false, error: 'invalid-lsp-payload' });
		await expect(run({ op: 'docOpen' }, service)).resolves.toEqual({ ok: false, error: 'invalid-lsp-payload' });
	});

	it('未知 op 返回 invalid-action', async () => {
		const service = new FakeService();
		await expect(run({ op: 'unknown', relPath: 'a.py' }, service)).resolves.toEqual({
			ok: false,
			error: 'invalid-action',
		});
	});

	it('relPath 越界（../ 上跳）返回 path-outside-workspace 且不触碰服务', async () => {
		const service = new FakeService();
		await expect(run({ op: 'docOpen', relPath: '../escape.py', text: 'x' }, service)).resolves.toEqual({
			ok: false,
			error: 'path-outside-workspace',
		});
		await expect(run({ op: 'docOpen', relPath: 'sub/../../escape.py', text: 'x' }, service)).resolves.toEqual({
			ok: false,
			error: 'path-outside-workspace',
		});
		expect(service.docCalls).toHaveLength(0);
		expect(service.queries).toHaveLength(0);
	});

	it('relPath 为绝对路径时拒绝', async () => {
		const service = new FakeService();
		await expect(run({ op: 'diagnostics', relPath: path.resolve('/etc/passwd') }, service)).resolves.toEqual({
			ok: false,
			error: 'path-outside-workspace',
		});
		expect(service.docCalls).toHaveLength(0);
	});
});

describe('runGenericLspAction 服务器热重载', () => {
	it('serverReload 分派到服务并回传动作', async () => {
		const service = new FakeService();
		const resp = await run({ op: 'serverReload', relPath: 'a.rs', serverId: 'rust' }, service);
		expect(resp).toEqual({ ok: true, action: 'reloaded' });
		expect(service.reloads).toEqual(['rust']);
	});

	it('缺少 serverId 时拒绝', async () => {
		const service = new FakeService();
		await expect(run({ op: 'serverReload', relPath: 'a.rs' }, service)).resolves.toEqual({
			ok: false,
			error: 'invalid-server',
		});
	});
});

describe('runGenericLspAction 文档同步', () => {
	it('relPath 统一 POSIX 并去前导斜杠后拼绝对路径', async () => {
		const service = new FakeService();
		const absRoot = path.resolve('/ws');
		const resp = await run({ op: 'docOpen', relPath: '\\src\\a.py', text: 'x' }, service, absRoot);
		expect(resp).toEqual({ ok: true, handled: true });
		expect(service.docCalls).toEqual([{ op: 'docOpen', absRoot, filePath: path.join(absRoot, 'src/a.py') }]);
	});

	it('docChange / docClose 分派到对应服务方法', async () => {
		const service = new FakeService();
		await run({ op: 'docChange', relPath: 'a.py', text: 'x' }, service);
		await run({ op: 'docClose', relPath: 'a.py' }, service);
		expect(service.docCalls.map((c) => c.op)).toEqual(['docChange', 'docClose']);
	});
});

describe('runGenericLspAction 查询换算', () => {
	it('completion 返回换算后的补全项，数组形态视为完整结果', async () => {
		const service = new FakeService();
		service.queryResult = [{ label: 'print', kind: 3 }];
		const resp = await run({ op: 'completion', relPath: 'a.py', line: 2, character: 3 }, service);
		expect(resp.items).toEqual([{ label: 'print', kind: 3 }]);
		expect(resp.isIncomplete).toBe(false);
		expect(service.queries[0]).toMatchObject({ kind: 'completion', line: 2, character: 3 });
	});

	it('completion 透传 isIncomplete（服务器单次只回一个窗口时须让 Monaco 继续请求）', async () => {
		const service = new FakeService();
		service.queryResult = { isIncomplete: true, items: [{ label: 'charAt(int arg0) : char' }] };
		const resp = await run({ op: 'completion', relPath: 'Main.java', line: 9, character: 10 }, service);
		expect(resp.items).toEqual([{ label: 'charAt(int arg0) : char' }]);
		expect(resp.isIncomplete).toBe(true);
	});

	it('hover 返回 Markdown 文本', async () => {
		const service = new FakeService();
		service.queryResult = { contents: { kind: 'markdown', value: 'hi' } };
		const resp = await run({ op: 'hover', relPath: 'a.py' }, service);
		expect(resp.contents).toBe('hi');
	});

	it('查询命中仍在索引的服务器时回传索引进度', async () => {
		const service = new FakeService();
		service.indexing = 'indexing (50%)';
		service.queryResult = { contents: { kind: 'markdown', value: 'hi' } };
		const resp = await run({ op: 'hover', relPath: 'a.py' }, service);
		expect(resp.indexing).toBe('indexing (50%)');
	});

	it('definition 返回位置集合（区间 1 起始）', async () => {
		const service = new FakeService();
		service.queryResult = [
			{ uri: 'file:///a.py', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 2 } } },
		];
		const resp = await run({ op: 'definition', relPath: 'a.py' }, service);
		expect(resp.locations).toEqual([
			{ uri: 'file:///a.py', range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 3 } },
		]);
	});

	it('definition 多结果完整回传（去重排序，不截断为首个）', async () => {
		const service = new FakeService();
		service.queryResult = [
			{ uri: 'file:///b.py', range: { start: { line: 2, character: 0 }, end: { line: 2, character: 1 } } },
			{ uri: 'file:///a.py', range: { start: { line: 4, character: 0 }, end: { line: 4, character: 2 } } },
			{ uri: 'file:///a.py', range: { start: { line: 4, character: 0 }, end: { line: 4, character: 2 } } },
		];
		const resp = await run({ op: 'definition', relPath: 'a.py' }, service);
		expect(resp.locations).toEqual([
			{ uri: 'file:///a.py', range: { startLineNumber: 5, startColumn: 1, endLineNumber: 5, endColumn: 3 } },
			{ uri: 'file:///b.py', range: { startLineNumber: 3, startColumn: 1, endLineNumber: 3, endColumn: 2 } },
		]);
	});

	it('formatting 返回文本编辑集合', async () => {
		const service = new FakeService();
		service.queryResult = [
			{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, newText: 'x' },
		];
		const resp = await run({ op: 'formatting', relPath: 'a.py' }, service);
		expect(resp.edits).toEqual([
			{ range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 }, newText: 'x' },
		]);
	});

	it('codeAction 透传 only 过滤数组', async () => {
		const service = new FakeService();
		await run({ op: 'codeAction', relPath: 'a.py', only: ['source'] }, service);
		expect(service.queries[0]).toMatchObject({ kind: 'codeAction', only: ['source'] });
	});

	it('codeAction 非法 only 时忽略过滤', async () => {
		const service = new FakeService();
		await run({ op: 'codeAction', relPath: 'a.py', only: 'source' }, service);
		expect(service.queries[0]!.only).toBeUndefined();
	});

	it('非法行号列号回落为 1', async () => {
		const service = new FakeService();
		await run({ op: 'hover', relPath: 'a.py', line: 0, character: 'abc' }, service);
		expect(service.queries[0]).toMatchObject({ line: 1, character: 1 });
	});
});

describe('runGenericLspAction 诊断', () => {
	it('返回换算后的诊断（位置 1 起始、级别归一）', async () => {
		const service = new FakeService();
		service.diagnostics = [
			{
				message: 'm',
				severity: 2,
				range: { start: { line: 2, character: 1 }, end: { line: 2, character: 4 } },
			},
		];
		const resp = await run({ op: 'diagnostics', relPath: 'a.py' }, service);
		expect(resp.diagnostics).toEqual([
			{ line: 3, character: 2, endLine: 3, endCharacter: 5, message: 'm', severity: 'warning' },
		]);
	});

	it('无诊断时返回空数组', async () => {
		const service = new FakeService();
		const resp = await run({ op: 'diagnostics', relPath: 'a.py' }, service);
		expect(resp).toEqual({ ok: true, diagnostics: [] });
	});

	it('透传未报告、未变化与失败清单', async () => {
		const service = new FakeService();
		service.unreported = ['a'];
		service.unchanged = ['b'];
		service.failed = ['c'];
		const resp = await run({ op: 'diagnostics', relPath: 'a.py' }, service);
		expect(resp).toMatchObject({ ok: true, unreported: ['a'], unchanged: ['b'], failed: ['c'] });
	});

	it('服务器仍在索引时回传索引进度', async () => {
		const service = new FakeService();
		service.indexing = 'importing Gradle project (45%)';
		const resp = await run({ op: 'diagnostics', relPath: 'a.py' }, service);
		expect(resp).toMatchObject({ ok: true, indexing: 'importing Gradle project (45%)' });
	});
});

describe('runGenericLspAction 符号定位', () => {
	/** 临时工作区 */
	let tempDir: string | undefined;

	afterEach(async () => {
		if (tempDir) {
			await fs.rm(tempDir, { recursive: true, force: true });
			tempDir = undefined;
		}
	});

	/** 创建工作区并写入文件，返回根与相对路径 */
	async function makeWorkspace(files: Record<string, string>): Promise<{ root: string; rel: string }> {
		tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-rpc-symbol-'));
		const rel = Object.keys(files)[0] ?? 'a.ts';
		for (const [name, content] of Object.entries(files)) {
			const filePath = path.join(tempDir, name);
			await fs.mkdir(path.dirname(filePath), { recursive: true });
			await fs.writeFile(filePath, content, 'utf8');
		}
		return { root: tempDir, rel };
	}

	it('符号不存在时返回 symbol-not-found 且不发起查询', async () => {
		const { root, rel } = await makeWorkspace({ 'a.ts': 'const value = 1;\n' });
		const service = new FakeService();
		const resp = await run({ op: 'definition', relPath: rel, symbol: 'missing' }, service, root);
		expect(resp).toMatchObject({ ok: false, error: 'symbol-not-found' });
		expect(service.queries).toHaveLength(0);
	});

	it('无行号时按首个整词出现换算查询位置（1 起始）', async () => {
		const { root, rel } = await makeWorkspace({ 'a.ts': 'const target = 1;\n' });
		const service = new FakeService();
		await run({ op: 'definition', relPath: rel, symbol: 'target' }, service, root);
		expect(service.queries[0]).toMatchObject({ line: 1, character: 7 });
	});

	it('指定行号时只解析该行内的符号列', async () => {
		const { root, rel } = await makeWorkspace({ 'a.ts': 'const x = 1;\nconst target = 2;\n' });
		const service = new FakeService();
		await run({ op: 'hover', relPath: rel, line: 2, symbol: 'target' }, service, root);
		expect(service.queries[0]).toMatchObject({ line: 2, character: 7 });
	});

	it('location 查询附加文本完整性提示且不影响结果', async () => {
		const { root, rel } = await makeWorkspace({ 'a.ts': 'const target = 1;\ntarget();\n' });
		const filePath = path.join(root, rel);
		const service = new FakeService();
		service.queryResult = [
			{
				uri: pathToFileURL(filePath).toString(),
				range: { start: { line: 0, character: 0 }, end: { line: 0, character: 6 } },
			},
		];
		const resp = await run({ op: 'definition', relPath: rel, symbol: 'target' }, service, root);
		expect(resp.ok).toBe(true);
		expect(Array.isArray(resp.notes)).toBe(true);
		expect((resp.notes as string[]).join('\n')).toContain('textual occurrence(s)');
	});

	it('全部出现均被结果覆盖时省略提示', async () => {
		const { root, rel } = await makeWorkspace({ 'a.ts': 'const target = 1;\n' });
		const service = new FakeService();
		service.queryResult = [
			{
				uri: pathToFileURL(path.join(root, rel)).toString(),
				range: { start: { line: 0, character: 0 }, end: { line: 0, character: 6 } },
			},
		];
		const resp = await run({ op: 'references', relPath: rel, symbol: 'target' }, service, root);
		expect(resp.ok).toBe(true);
		expect(resp.notes).toBeUndefined();
	});
});

describe('runGenericLspAction 文件内符号查询', () => {
	it('query 返回匹配符号并标注容器', async () => {
		const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
		const service = new FakeService();
		service.queryResult = [
			{
				name: 'Schema',
				kind: 12,
				range,
				selectionRange: range,
				children: [{ name: 'isInt', kind: 12, range: { start: { line: 4, character: 0 }, end: { line: 4, character: 1 } }, selectionRange: { start: { line: 4, character: 0 }, end: { line: 4, character: 1 } } }],
			},
		];
		const resp = await run({ op: 'documentSymbol', relPath: 'a.ts', query: 'isint' }, service);
		expect(resp.matches).toEqual(['function isInt @ line 5 (in Schema)']);
	});

	it('无匹配时返回空数组而不是失败', async () => {
		const service = new FakeService();
		service.queryResult = [];
		const resp = await run({ op: 'documentSymbol', relPath: 'a.ts', query: 'missing' }, service);
		expect(resp.ok).toBe(true);
		expect(resp.matches).toEqual([]);
	});
});
