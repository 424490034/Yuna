/**
 * lspFormattingQuery 单测：格式化请求按整份 source 下发，缩进参数取最小空格策略。
 */
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DocumentFormattingRequest } from 'vscode-languageserver-protocol';

import { executeLspQuery } from '../lspQueryExecutor';
import type { LspQuerySession } from '../lspQueryExecutor';

describe('LSP 格式化查询', () => {
	it('仅请求整份文档（source only）并携带最小空格缩进参数', async () => {
		const calls: Array<{ type: unknown; params: unknown }> = [];
		const manager: LspQuerySession = {
			requestForDocument: (async (_uri, type, params) => {
				calls.push({ type, params });
				return null;
			}) as LspQuerySession['requestForDocument'],
		};
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-format-'));
		const filePath = path.join(root, 'main.ts');
		try {
			// info 隔离上层目录遗留配置，固定本目录 editorconfig 后再验证内容缩进
			await fs.writeFile(
				path.join(root, '.editorconfig'),
				'root = true\n[*]\nindent_style = space\nindent_size = 2\n',
				'utf8',
			);
			await executeLspQuery(manager, {
				kind: 'formatting',
				workspaceRoot: root,
				filePath,
				line: 1,
				character: 1,
				content: 'function f() {\n  const a = 1;\n    return a;\n}\n',
			});

			expect(calls).toHaveLength(1);
			expect(calls[0].type).toBe(DocumentFormattingRequest.type);
			const params = calls[0].params as {
				textDocument: { uri: string };
				options: { tabSize: number; insertSpaces: boolean };
				range?: unknown;
			};
			expect(params.textDocument.uri).toContain('main.ts');
			expect(params.range).toBeUndefined();
			expect(params.options).toMatchObject({ tabSize: 2, insertSpaces: true });
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
