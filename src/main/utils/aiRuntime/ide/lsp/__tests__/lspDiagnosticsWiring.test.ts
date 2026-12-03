/**
 * @jest-environment node
 */
// info 诊断缓存键依赖 realpath，跨 checkout 用例需要真实文件系统
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Diagnostic } from 'vscode-languageserver-protocol';
import { LspDiagnosticsStore } from '../lspDiagnosticsStore';

/** 构造诊断 */
function diag(message: string, severity: Diagnostic['severity']): Diagnostic {
	return {
		message,
		severity,
		range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
	};
}

/** 尝试创建符号链接，失败返回 false */
function trySymlink(target: string, link: string): boolean {
	try {
		fs.symlinkSync(target, link, 'file');
		return true;
	} catch {
		return false;
	}
}

describe('LspDiagnosticsStore 聚合排序', () => {
	it('推送与拉取合并后错误排在警告前', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-store-'));
		try {
			const file = path.join(dir, 'a.ts');
			fs.writeFileSync(file, '', 'utf8');
			const store = new LspDiagnosticsStore();
			store.ingestPush('lint', file, [diag('warn', 2)]);
			const merged = store.ingestPull('ts', file, [diag('error', 1)]);
			expect(merged.map((item) => item.message)).toEqual(['error', 'warn']);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('LspDiagnosticsStore 跨 checkout 归一', () => {
	it('符号链接与真实路径共用同一缓存槽', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-store-'));
		try {
			const target = path.join(dir, 'a.ts');
			const link = path.join(dir, 'alias.ts');
			fs.writeFileSync(target, '', 'utf8');
			if (!trySymlink(target, link)) {
				// info 无符号链接权限时跳过物理文件断言
				return;
			}
			const store = new LspDiagnosticsStore();
			store.ingestPush('ts', target, [diag('m', 1)]);
			expect(store.get(link)).toHaveLength(1);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});
