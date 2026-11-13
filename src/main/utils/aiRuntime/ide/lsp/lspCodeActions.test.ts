/**
 * @jest-environment node
 */
// info 纯函数合并与请求编排，node 环境避免 jsdom 干扰
import type { CodeAction, CodeActionParams } from 'vscode-languageserver-protocol';
import { mergeCodeActions, requestCodeActions } from './lspCodeActions';

/** 构造命令型代码操作 */
function commandAction(title: string, command: string, data?: unknown): CodeAction {
	return {
		title,
		kind: 'source',
		command: { title, command },
		...(data !== undefined ? { data } : {}),
	};
}

/** 测试用选中区间（0 起始） */
const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };

describe('mergeCodeActions', () => {
	it('基础响应为空时直接返回补充响应', () => {
		const source = commandAction('Organize Imports', 'organize');
		expect(mergeCodeActions(null, [source])).toEqual([source]);
	});

	it('结构相同的重复项只保留一次', () => {
		const action = commandAction('Organize Imports', 'organize');
		expect(mergeCodeActions([action], [action])).toEqual([action]);
	});

	it('标题相同但载荷不同时保留为不同项', () => {
		const first = commandAction('Refactor', 'first');
		const second = commandAction('Refactor', 'second');
		expect(mergeCodeActions([first], [second])).toEqual([first, second]);
	});

	it('同一响应内的重复项不被合并', () => {
		const action = commandAction('Refactor', 'same');
		expect(mergeCodeActions([action, action], [])).toEqual([action, action]);
	});
});

describe('requestCodeActions', () => {
	it('未指定 kind 时同时请求默认与 source 类并合并', async () => {
		const quickFix = commandAction('Quick Fix', 'quickfix');
		const organize = commandAction('Organize Imports', 'organize');
		const calls: Array<string[] | undefined> = [];
		const send = async (params: CodeActionParams): Promise<CodeAction[]> => {
			calls.push(params.context.only);
			return params.context.only?.includes('source') ? [organize] : [quickFix];
		};
		const result = await requestCodeActions(send, { uri: 'file:///a.py', range: RANGE });
		expect(calls).toEqual([undefined, ['source']]);
		expect(result).toEqual([quickFix, organize]);
	});

	it('显式 kind 时只按该过滤请求一次', async () => {
		const organize = commandAction('Organize Imports', 'organize');
		const calls: Array<string[] | undefined> = [];
		const send = async (params: CodeActionParams): Promise<CodeAction[]> => {
			calls.push(params.context.only);
			return [organize];
		};
		const result = await requestCodeActions(send, {
			uri: 'file:///a.py',
			range: RANGE,
			only: ['source.organizeImports'],
		});
		expect(calls).toEqual([['source.organizeImports']]);
		expect(result).toEqual([organize]);
	});

	it('服务器忽略 only 时合并结果不重复', async () => {
		const action = commandAction('Organize Imports', 'organize');
		const send = async (): Promise<CodeAction[]> => [action];
		const result = await requestCodeActions(send, { uri: 'file:///a.py', range: RANGE });
		expect(result).toEqual([action]);
	});
});
